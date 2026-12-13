# Viva Q&A: likely examiner questions, answered from our code

File references are relative to the repo root.

## Architecture
**Q: Why three services instead of one?**
The React client (`client/`), a Node/Express API (`server/`) and a Python FastAPI AI service (`ai-service/`). The ML libraries (YOLOv8, TensorFlow/DeepFace) only exist in Python, while Node is better at many concurrent sockets and I/O. The browser **never** talks to the AI service: Node proxies it (`server/src/routes/safetyDetection.js`), so access control lives in one place and camera URLs and credentials never reach the browser.

**Q: How do the services trust each other?**
A shared secret in the `X-Internal-Token` header, compared in constant time (`crypto.timingSafeEqual` in `server/src/middleware/internalAuth.js`, `hmac.compare_digest` in Python). It fails closed if the secret isn't set. AI → Node calls hit `/api/internal/*`; Node → AI calls carry the same header.

**Q: Why PostgreSQL and Prisma?**
Relational data with strong integrity: unique constraints do real work (one check-in per worker per day `@@unique([workerId, date])`, one employee ID per project, one engineer assignment). Prisma gives typed queries and versioned migrations (`server/prisma/migrations/`, 9 of them).

**Q: How does real-time work?**
Socket.io. The connection is authenticated with the JWT (`sockets/auth.js`); a user joins `project:<id>` only after a membership check (`sockets/rooms.js`), plus a **staff** or **client** room. Events that name workers go to staff in full and to clients redacted (`utils/workerPrivacy.js`).

## Module 1: Auth
**Q: How are passwords stored?** bcrypt with cost 12, never reversible. The policy is: 8+ characters, letters and digits, not a common password, not containing your name or email, at most 72 bytes (`utils/passwordPolicy.js`).

**Q: What happens on logout? Can a stolen token still be used?** Logout increments `users.tokenVersion`. Access tokens carry `tv`, and **every request re-reads the user** (`middleware/auth.js`), so a logged-out, deactivated or role-changed user is cut off immediately, not after 24 hours.

**Q: Can someone find out which emails are registered?** No. Login gives the same 401 for unknown, Google-only, invited and wrong-password accounts, and an unknown email still costs one bcrypt compare (a dummy hash), so timing doesn't leak either. Forgot-password and resend-verification give the same answer for any email. (Registration does say "email already registered"; that was a requirement.)

**Q: How do the email links work?** 32 random bytes, emailed raw; the DB stores only the **SHA-256 hash**. Verification lasts 24 h, invites 72 h, resets 1 h. All single use (the hash is cleared). A reset signs out every device.

**Q: Brute force?** IP rate limits on every auth endpoint, plus **10 failed logins lock that account for 15 minutes** however many IPs are used (`utils/rateLimit.js failureLimiter`). These are in-memory: fine for one process, Redis if scaled out.

## Module 2: Projects
**Q: Can an engineer read another project's data by changing the ID in the URL?** No. Every project route checks role **and** membership (`utils/projectAccess.js userHasProjectAccess`), and we answer **404** rather than 403, so they can't even confirm the project exists. The e2e suite tests this for every module.

## Module 3: Site updates
**Q: How are files uploaded?** The browser asks the API for a **presigned URL** (15 min, content type must match the extension, name sanitised), then uploads straight to S3-compatible storage, so large videos never pass through Node. The API only accepts URLs inside our bucket, which prevents stored `javascript:` links and hotlinking.

## Module 4: Live monitoring
**Q: How does a camera stream reach the browser?** The API runs ffmpeg against the camera source and relays MJPEG (`routes/cameraStream.js`). The source is validated first (`utils/cameraSource.js`), and ffmpeg is spawned with an argument array, never a shell, so there's no command injection. The token goes in the query string only because `<img>` can't send headers.

## Module 5: Safety (AI)
**Q: Which model, and how good is it?** YOLOv8s fine-tuned on construction images, with classes helmet, vest and head. On the held-out test split (2,455 images): **mAP@0.5 = 0.891**, precision 0.876, recall 0.846 (vest 0.862, head 0.905). See `docs/ai/AI_VERIFICATION.md`.

**Q: The model has no "no vest" class. How do you detect a missing vest?** Every head or helmet box is a person; we estimate a torso box below the head (1.4 head-widths either side, 3 head-heights down); if no detected vest overlaps it, that person has no vest (`ai-service/services/ppe_rules.py`). It skips far-away people and torsos cut off by the frame edge. Honest limitation: if the model misses a vest, the rule raises a false NO_VEST (shown in the verification doc).

**Q: Doesn't the same person trigger an alert every frame?** No. An IoU tracker gives each head a track id; one alert per person per violation per 15 minutes. An unidentified person is keyed by their track, and the same spot within the cooldown counts as the same person (a short occlusion doesn't re-alert). A **different** unidentified person still gets their own alert; before our fix the second one was silently dropped.

**Q: Does it only work when someone watches?** Not any more. The AI service polls the camera list every 60 s and monitors every network camera continuously.

**Q: How is a violation linked to a worker?** The head crop goes through ArcFace and is matched against that project's enrolled workers (cosine ≥ 0.65). The match is cached per track. With no match the alert is saved as "Unidentified person", and an admin or engineer can **assign** it later; who reviewed it is recorded.

**Q: Why should we trust the snapshot?** It's the actual frame, annotated, with the offending person boxed, stored in S3 and linked from the alert row.

## Module 6: Attendance (face recognition)
**Q: How does enrolment work?** 5–15 photos → one ArcFace embedding each → averaged into one **L2-normalised centroid**. A photo with more than one face is refused (OpenCV counts faces first, because deepface would silently pick one). A face already enrolled under another ID is refused.

**Q: How accurate is it? What's the threshold?** On the LFW benchmark (20 enrolled, 10 never enrolled): **at 0.65, 0% of strangers or wrong people were accepted**, and 47% of single photos of real people were rejected. We chose zero false matches because blaming or checking in the wrong person is worse than a retry, and a scan checks ~19 frames, so one rejected photo rarely means a missed check-in. On real site photos the threshold should be re-tuned with `scripts/verify_faces.py`.

**Q: Is biometric data safe?** The embedding is stored as numbers only, never returned by any API (`select` excludes it), only sent to the AI service over the internal channel, and only staff can enrol. Unknown visitors are stored as a **snapshot only**, with no embedding.

**Q: Can I check in twice, or a friend for me?** Twice: no, the DB has a unique (worker, date). A friend: only by looking like you. There's no liveness check, which is a known limitation.

## Module 7: Reports
**Q: How do you make sure the dashboard and the PDF agree?** One function, `services/reportingService.getProjectSummary`, feeds the analytics API, the PDF generator and the cron, and every number is computed by the database (groupBy, count, SQL), not JS loops.

**Q: When do reports run?** `node-cron`: daily at 00:00, weekly on Sunday 00:00, in `Asia/Karachi` (`CRON_TIMEZONE`). PDFs go to S3, a `reports` row is saved, and the client is emailed if SMTP is configured.

## Testing & quality
**Q: How did you test it?** `npm test` runs everything: 18 unit tests, a **711-request / 915-assertion** Postman/Newman API suite on a throwaway database, the client build, and the AI integration stages. AI pipelines were also tested end to end with a test video served as an RTSP camera (MediaMTX), plus browser tests with Playwright at desktop and phone widths.

**Q: What doesn't work yet?** Honest list: NO_VEST depends on vest recall; face accuracy needs team-photo tuning; no liveness check; in a split cloud deployment the API can't reach LAN cameras for raw tiles and clips; snapshots are public-by-URL (random keys); rate limits are per process.
