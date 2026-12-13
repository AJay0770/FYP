# AI verification: PPE detection and face recognition

Measured 2026-12-13 on the dev PC (CPU only: Python 3.11, ultralytics 8.0.0, torch 2.0.1 CPU, deepface 0.0.71 / ArcFace). Every number below is reproducible with the scripts named next to it.

## 1. PPE detector (`ai-service/models/best.pt`)

**Model:** YOLOv8s fine-tuned on construction images (11.1M parameters, 22.5 MB). Classes: `0 helmet`, `1 vest`, `2 head`. `head` means a *bare* head, so it is the NO_HELMET signal itself. There is no `person` class and no "no vest" class.

### 1a. Test-split metrics (recorded at training time)
From `ai-service/TRAINING.md`: Ultralytics `val` on the held-out **test split, 2,455 images**, on 2026-09-10.

| Class | Precision | Recall | mAP@0.5 | mAP@0.5:0.95 |
|---|---|---|---|---|
| helmet | 0.917 | 0.851 | 0.908 | 0.577 |
| vest | 0.824 | 0.789 | 0.862 | 0.512 |
| head (no helmet) | 0.889 | 0.898 | 0.905 | 0.477 |
| **all** | **0.876** | **0.846** | **0.891** | **0.522** |

**Not re-run here.** The training dataset (`C:/Projects/FYP/Dataset`, ~22k images) is not on this PC. To reproduce, copy it back and run:
`python scripts/verify_ppe.py --val data/dataset_test_eval.yaml`

### 1b. Rules on top of the model (what turns boxes into alerts)
- **NO_HELMET** = any `head` box (model output, ≥ 0.5 confidence).
- **NO_VEST** (new, `services/ppe_rules.py`) = every `head` or `helmet` box is one person. A torso box is estimated below the head (±1.4 head-widths wide, 3 head-heights tall). If no `vest` box overlaps it by ≥25%, that person has no vest. It is skipped when the head is under 18 px (too far away to judge) or when the torso would leave the frame (a close-up).
- **One alert per person:** an IoU tracker gives each head a track id. Unidentified people are keyed by track, and the same violation in the same spot (IoU ≥ 0.3) within the 15-minute cooldown counts as the same person.

### 1c. Sample images (`python scripts/verify_ppe.py --images data/test_images`)

| Image | Model saw (≥ 0.5) | Verdict | Correct? |
|---|---|---|---|
| 000534 (group, 9 people) | 5 helmets, 4 heads | NO_HELMET + NO_VEST | ✅ 4 bare heads; nobody wears a vest |
| 000010 (5 workers) | 5 helmets, 5 vests | OK | ✅ |
| 000021 | helmet, vest | OK | ✅ |
| 000022 (miners) | 7 helmets | NO_VEST | ✅ no hi-vis |
| 000009 (worker on lift) | helmet | NO_VEST | ❌ **false NO_VEST**: wears a yellow hi-vis vest the model never detects (not even at 0.25) |
| 000034 (welder) | helmet | OK | ⚠️ the vest check was skipped by its guard rails |
| 000036 (4 workers) | 1 helmet | OK | ❌ **missed**: a second helmet at 0.30 (below threshold); blue-uniform workers not flagged |

![violations](samples/violations-helmet-and-vest.jpg) ![ok](samples/ok-helmets-and-vests.jpg)
![correct no vest](samples/correct-no-vest.jpg) ![failure: vest not detected](samples/failure-vest-not-detected.jpg)

**Confidence threshold:** kept at **0.5**. Lowering it to 0.25–0.35 would recover 000036's second helmet, but without labels for these photos there is no way to measure the extra false positives. The recorded test metrics above are at the default setting. `verify_ppe.py --labels <yolo labels>` reports precision and recall at 0.25/0.35/0.5/0.6/0.7 as soon as labelled real photos exist.

### 1d. Known failure cases
1. **Vests the model misses → false NO_VEST** (000009). The rule is only as good as vest recall (0.789 on the test split). Mitigation: retrain with more hi-vis examples, or switch it off with `VEST_CHECK=false`.
2. **Close-up portraits are out of distribution.** On LFW head-shots the model called hair a `helmet` (0.45–0.60) in 3 of 10 photos. Site cameras see people from 2–20 m, which is what it was trained on.
3. **Far-away people** (heads under ~18 px) are skipped by the vest rule and often missed by the detector.
4. **Low confidence** in poor light (000036).
5. **Helmet held in hand:** not yet measured; photos needed (see `ai-service/data/verify/README.md`).

### 1e. End to end without a real camera (`docs/audit/probes/always-on-chain.js`)
Setup: the test video is served as RTSP by MediaMTX (`rtsp://127.0.0.1:8555/site-cam`) and registered through the API as a WORK_AREA camera and an ENTRANCE camera. **Nobody opened a live view.**

| Step | Result |
|---|---|
| Always-on pick-up | Cameras monitored within one refresh (≤ 60 s) |
| Frame → detection → alert | ✅ NO_HELMET and NO_VEST alerts posted by the AI service |
| Saved in the DB | ✅ 16 alerts across 2 cameras (per camera: 4 NO_HELMET + 4 NO_VEST, one per person), then **no repeats** for the rest of the 2.5 min |
| Snapshot stored | ✅ annotated JPEG, offending person boxed in yellow (below) |
| Real time on the dashboard | ✅ `safety:alert` reached staff (with worker) and client (without worker) sockets |
| History and reports | ✅ alert log, worker history, analytics `byType` / `byCamera` / `identified` / `unidentified`, PDF counts |
| Before the de-dup fix | ❌ 94 alerts in 2.5 min (tracks lost between video cuts), which is why the same-spot rule exists |

![alert evidence](samples/alert-evidence-snapshot.jpg)

**Performance (CPU):** YOLOv8s takes 0.25–0.40 s per frame. ArcFace runs once per person track (cached), not on every frame.

## 2. Face recognition (attendance and violation attribution)

**Pipeline:** OpenCV face detector → ArcFace 512-d embedding → L2-normalised **centroid** of the enrolment photos → cosine similarity, accepted at `FACE_MATCH_THRESHOLD`.

### 2a. Accuracy on a labelled set (`python scripts/verify_faces.py --lfw --people 20 --unknown-people 10`)
Team photos weren't available, so the public **LFW** benchmark was used: 20 people enrolled from 5 photos each, 96 photos of them as probes, plus 47 photos of 10 people **never enrolled**.

| Threshold | Genuine rejected (FRR) | Wrong person accepted (FAR) |
|---|---|---|
| 0.40 | 11.5% | 10.5% |
| 0.50 | 16.7% | 4.2% |
| 0.60 | 34.4% | 4.2% |
| **0.65 (new default)** | **46.9%** | **0%** |
| 0.68 (old default) | 54.2% | 0% |
| 0.75 | 77.1% | 0% |

- Genuine similarity: mean 0.618, 5th percentile 0.277. Impostor: mean 0.297, 95th percentile 0.468, **max 0.645**.
- At 0.68: 45.8% identification accuracy, **0 wrong-person matches, 0 false matches of strangers**.
- **Decision:** the default is now **0.65**, the lowest threshold with zero false matches on this set (strictly better than 0.68). Blaming or checking in the wrong person costs more than a retry, so it was not lowered further. A rejected single photo is also mild in practice: an attendance scan checks ~19 frames, and any one match counts.

### 2b. Edge cases (enrolment)

| Case | Result |
|---|---|
| Group photo (9 people) | **Refused (422): "5 faces – use a photo of the worker alone"**. Before the fix it enrolled one random face. |
| Three faces side by side | Faces counted = 3 → refused |
| Blank image / very dark photo | No face → refused |
| Same face enrolled under a second employee ID | **Refused (409 DUPLICATE_FACE)**, naming the existing worker |
| Duplicate employee ID | Refused (409), also enforced by a DB unique index |

### 2c. Violation → identified person (`docs/audit/probes/attribution-chain.js`)
One LFW person was enrolled through the real API (6 photos), and other photos of them, bare-headed, were served as an RTSP camera.
- With the threshold at 0.55 (for this test only): the NO_HELMET alert was saved **against the enrolled worker** and appears in their history. ✅
- At 0.65, after **H.264 compression** this person's frames scored 0.58–0.66, so the alert was saved as **Unidentified**. Compression and pose lower similarity, so **enrol workers with photos taken by the same site camera**, then re-tune the threshold with `verify_faces.py --dataset data/verify/faces`.

### 2d. Known limitations
- deepface 0.0.71 embeds **one face per frame**: in a group at the gate, one person is checked in per frame. The entrance loop runs every 3 s, so a queue is handled over several seconds.
- Poor light and side angles lower similarity (the 5th-percentile genuine score is 0.28).
- The unknown-visitor log keeps **snapshots only**, never embeddings, and de-duplicates the same face for 10 minutes.

## 3. To do with real data (folders ready in `ai-service/data/verify/`)
1. Team photos → `verify_faces.py --dataset data/verify/faces` → set `FACE_MATCH_THRESHOLD` from the sweep.
2. Site photos in the 8 PPE categories → `verify_ppe.py --images data/verify/ppe` (scores itself per category).
3. Copy the dataset back → `verify_ppe.py --val data/dataset_test_eval.yaml` to re-confirm the test-split metrics.
