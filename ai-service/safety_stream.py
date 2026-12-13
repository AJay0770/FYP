"""BuildSite360 - live PPE safety detection stream (FastAPI + OpenCV + YOLOv8).

Serves an annotated MJPEG stream and a JSON view of the current detections for
one or more camera sources, and reports PPE violations back to the Node API so
they land in the database and reach the browser over Socket.io.

    Node API  --GET /stream?source=...-->  this service --> MJPEG (boxes drawn)
                                                |
                                                +--POST /api/internal/safety-alert--> Node API --socket--> React

Camera sources are accepted in five shapes (see `resolve_source`):

    http(s)://host:8080/video   Android IP Webcam / any MJPEG or HTTP feed
    rtsp://user:pass@host/live  IP camera
    /path/to/clip.mp4           video file (loops, useful for demos/tests)
    /dev/video0                 Linux V4L2 device
    0, 1, 2 ...                 OpenCV device index (built-in/USB webcam)

Run:
    cd ai-service
    python safety_stream.py                       # honours STREAM_PORT (default 8554)
    uvicorn safety_stream:app --port 8554         # equivalent

Endpoints:
    GET /health                      liveness + whether the model loaded
    GET /stream                      multipart/x-mixed-replace MJPEG
    GET /detections/latest           current detections, per-class counts, alerts
    GET /stats                       aggregate counters for every active worker
    GET /cameras                     active workers and their state

The model is OPTIONAL at boot: if `models/best.pt` is missing the service still
streams raw frames and reports `model_loaded: false`, so camera wiring can be
verified before the model has finished training.
"""

from __future__ import annotations

import base64
import hmac
import secrets
import logging
import os
import re
import threading
import time
from collections import Counter, deque
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import cv2
import requests
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, StreamingResponse

from services.ppe_rules import IouTracker, find_missing_vests, iou

SERVICE_ROOT = Path(__file__).resolve().parent
REPO_ROOT = SERVICE_ROOT.parent

# Precedence, highest first: real environment variables, then .env.local
# (machine-specific), then .env (committed defaults).
#
# Every call passes override=False, so whatever is already set wins and the
# files are consulted in the order listed. Loading .env.local with override=True
# would look equivalent but is not: it would also clobber variables the operator
# explicitly exported, so `CAMERA_SOURCE=... python safety_stream.py` would
# silently run against the wrong camera.
for _env_file in (
    SERVICE_ROOT / ".env.local",
    REPO_ROOT / ".env.local",
    SERVICE_ROOT / ".env",
    REPO_ROOT / ".env",
):
    load_dotenv(_env_file, override=False)

logging.basicConfig(
    level=os.getenv("LOG_LEVEL", "INFO").upper(),
    format="%(asctime)s %(levelname)-7s [safety_stream] %(message)s",
)
log = logging.getLogger("safety_stream")

# --------------------------------------------------------------------------
# Configuration
# --------------------------------------------------------------------------


def resolve_model_path(configured: str | None) -> Path:
    """Resolve YOLO_MODEL_PATH, which is conventionally written repo-relative.

    `ai-service/models/best.pt` in .env.local means the same file whether the
    service is started from the repo root or from ai-service/. Relative paths are
    therefore tried against the repo root and the service root, not just the
    working directory - otherwise the same config silently fails depending on
    where you launched it from.
    """
    raw = (configured or "models/best.pt").strip()
    candidate = Path(raw)

    if candidate.is_absolute():
        return candidate

    for base in (Path.cwd(), REPO_ROOT, SERVICE_ROOT):
        resolved = (base / candidate).resolve()
        if resolved.exists():
            return resolved

    # Nothing exists yet (the model has not been trained). Report the path
    # train_model.py will publish to, so the warning names the right file.
    base = REPO_ROOT if candidate.parts and candidate.parts[0] == SERVICE_ROOT.name else SERVICE_ROOT
    return (base / candidate).resolve()


MODEL_PATH = resolve_model_path(os.getenv("YOLO_MODEL_PATH"))
CAMERA_SOURCE = os.getenv("CAMERA_SOURCE", "0")
CAMERA_TYPE = os.getenv("CAMERA_TYPE", "auto")
CONFIDENCE_THRESHOLD = float(os.getenv("SAFETY_CONFIDENCE_THRESHOLD", "0.5"))
STREAM_PORT = int(os.getenv("STREAM_PORT", "8554"))
STREAM_FPS = float(os.getenv("STREAM_FPS", "12"))
INFERENCE_FPS = float(os.getenv("INFERENCE_FPS", "4"))
JPEG_QUALITY = int(os.getenv("STREAM_JPEG_QUALITY", "80"))
FRAME_WIDTH = int(os.getenv("STREAM_FRAME_WIDTH", "960"))  # 0 disables downscaling

NODE_API_URL = os.getenv("NODE_API_URL", "http://localhost:3000").rstrip("/")
INTERNAL_TOKEN = os.getenv("X_INTERNAL_TOKEN")
# `or None` matters: .env.local ships SAFETY_CAMERA_ID= blank, and an empty
# string would read as "configured" and be sent as a camera id the API rejects.
DEFAULT_CAMERA_ID = os.getenv("SAFETY_CAMERA_ID") or None  # optional: alert attribution
# 15 minutes, not the old 60s: a violation is now attributed to a specific
# enrolled worker (see "Per-worker face matching" below), so the cooldown is
# keyed per worker+violation type, not per camera - the same worker standing
# in frame bare-headed for an extended period shouldn't re-alert every minute.
ALERT_COOLDOWN_SECONDS = float(os.getenv("ALERT_COOLDOWN_SECONDS", str(15 * 60)))

# --------------------------------------------------------------------------
# Per-worker face matching
# --------------------------------------------------------------------------
#
# Every hazard detection is face-matched against that camera's project's
# enrolled workers, so a violation names the worker when it can.
#
# A hazard that matches nobody (a visitor, a worker not yet enrolled) is still
# a real PPE violation on site, so by default it is reported as an
# *unidentified* violation (workerId null) instead of being dropped - otherwise
# a site with no enrolled faces would never record a single live alert. Set
# ALERT_UNIDENTIFIED_VIOLATIONS=false to restore the stricter rule: only
# matched, enrolled workers are ever alerted; others are shown on the feed only.
#
# Matching uses the same ArcFace/cosine-similarity approach already used for
# attendance (see services/attendance_detector.py) - reused here rather than
# reinvented, including the same threshold-is-a-similarity-not-a-distance
# caveat documented in scripts/match_face.py.
# 0.65: the lowest value with zero false matches in docs/ai/AI_VERIFICATION.md
# (LFW, 20 enrolled + 10 never-enrolled people). Re-tune on real site photos
# with scripts/verify_faces.py.
FACE_MATCH_THRESHOLD = float(os.getenv("FACE_MATCH_THRESHOLD", "0.65"))
ALERT_UNIDENTIFIED = os.getenv("ALERT_UNIDENTIFIED_VIOLATIONS", "true").strip().lower() != "false"
FACE_MATCH_MODEL = "ArcFace"
# "opencv", not "retinaface": retinaface crashes outright in this project's
# actual installed combo (deepface==0.0.71 + retina-face==0.0.18 + TF 2.15) -
# see ai-service/endpoints/enrollment.py for the full explanation.
FACE_MATCH_DETECTOR_BACKEND = "opencv"
# How often to re-fetch a camera's enrolled-worker list. Long enough that
# matching a violation doesn't cost a Node round-trip every time, short enough
# that a worker enrolled mid-shift is usable without restarting this service.
WORKER_CACHE_TTL_SECONDS = float(os.getenv("WORKER_CACHE_TTL_SECONDS", "300"))

# Always-on monitoring: watch every network camera the Node API lists
# (GET /api/internal/cameras), not only while someone has its live view open.
# Before this, an unwatched site raised no safety alerts at all.
ALWAYS_ON_MONITORING = os.getenv("ALWAYS_ON_MONITORING", "true").strip().lower() != "false"
MONITOR_REFRESH_SECONDS = float(os.getenv("MONITOR_REFRESH_SECONDS", "60"))

# ENTRANCE-zone cameras also check faces every few seconds: a recognised worker
# is checked in (once a day, enforced by the API), an unrecognised face goes to
# the unknown-visitor log. The same unknown face is logged once per
# UNKNOWN_VISITOR_REPEAT_SECONDS (two faces at least this similar are treated
# as the same visitor - looser than FACE_MATCH_THRESHOLD on purpose: it only
# de-duplicates the log, it never identifies anyone).
ENTRANCE_ATTENDANCE = os.getenv("ENTRANCE_ATTENDANCE", "true").strip().lower() != "false"
ENTRANCE_FACE_INTERVAL = float(os.getenv("ENTRANCE_FACE_INTERVAL", "3"))
UNKNOWN_VISITOR_REPEAT_SECONDS = float(os.getenv("UNKNOWN_VISITOR_REPEAT_SECONDS", "600"))
UNKNOWN_SAME_PERSON_SIMILARITY = float(os.getenv("UNKNOWN_SAME_PERSON_SIMILARITY", "0.55"))
# How long a track that matched nobody waits before its face is tried again.
UNMATCHED_RETRY_SECONDS = float(os.getenv("UNMATCHED_RETRY_SECONDS", "5"))
# Unidentified violation boxes overlapping at least this much (IoU) are the
# same person for the alert cooldown, even if the tracker lost and re-found them.
UNIDENTIFIED_SAME_SPOT_IOU = float(os.getenv("UNIDENTIFIED_SAME_SPOT_IOU", "0.3"))

OPEN_RETRY_SECONDS = float(os.getenv("CAMERA_RETRY_SECONDS", "5"))
IDLE_SHUTDOWN_SECONDS = float(os.getenv("CAMERA_IDLE_SHUTDOWN_SECONDS", "120"))
MAX_CONSECUTIVE_READ_FAILURES = 30
MAX_WORKERS = int(os.getenv("MAX_CAMERA_WORKERS", "8"))

# Fallback only, used before the model has loaded (or if it fails to load) so
# /health and /detections/latest still have *some* class list to report. Once
# a model is loaded, `get_class_names()` reads its real classes instead - see
# below. The trained model (ai-service/TRAINING.md) actually has 3 classes:
# `helmet`, `vest` (PPE present) and `head` (a bare head with no helmet - this
# IS the NO_HELMET violation signal, not a fourth unrelated concept). This
# constant intentionally reflects that real model rather than the originally
# planned 4-class hardhat/construction_worker/ppe/no_ppe scheme, which this
# project never actually trained.
CLASS_NAMES = ["helmet", "vest", "head"]

# Classes the model can detect but the site must not show (dropped before
# drawing, counting, alerting or reporting). Empty by default: vest boxes now
# drive a real NO_VEST check (VEST_CHECK below, services/ppe_rules.py), so they
# are shown. HIDDEN_CLASSES=vest hides them again and switches that check off.
HIDDEN_CLASSES = {c.strip().lower() for c in os.getenv("HIDDEN_CLASSES", "").split(",") if c.strip()}

# NO_VEST without a "bare torso" class: every head/helmet box is one person, a
# torso region is estimated below it, and no overlapping vest box = no vest.
# A heuristic with guard rails (far-away people and torsos cut off by the frame
# edge are skipped) - see services/ppe_rules.py and docs/ai/AI_VERIFICATION.md.
VEST_CHECK = os.getenv("VEST_CHECK", "true").strip().lower() != "false" and "vest" not in HIDDEN_CLASSES

# `head` (bare head, no helmet) is this model's actual hazard signal. The
# no_ppe/no_helmet/no_vest spellings are kept too in case a future retrain
# adds explicit negative classes per TRAINING.md's other documented option.
HAZARD_CLASSES = {
    "head", "no_ppe", "no-ppe", "noppe", "no_helmet", "no-helmet", "no_vest", "no-vest",
}

# BGR - OpenCV channel order, not RGB.
COLOR_SAFE = (76, 175, 80)      # green  - PPE present
COLOR_HAZARD = (54, 67, 244)    # red    - PPE missing, attributed to an enrolled worker
COLOR_PERSON = (219, 152, 52)   # blue   - a worker, neither safe nor hazardous alone
COLOR_UNIDENTIFIED = (33, 165, 245)  # amber - a bare head that isn't an enrolled worker
CLASS_COLORS = {
    "helmet": COLOR_SAFE,
    "vest": COLOR_SAFE,
    "head": COLOR_HAZARD,
    # Kept for a future retrain with the originally planned classes.
    "hardhat": COLOR_SAFE,
    "ppe": COLOR_SAFE,
    "construction_worker": COLOR_PERSON,
    "no_ppe": COLOR_HAZARD,
    "no_vest": COLOR_HAZARD,
}

# The Prisma `ViolationType` enum only has NO_HELMET and NO_VEST, so a model
# class has to be mapped onto one of them before the API will accept it.
# `head` (bare head, no helmet) maps directly to NO_HELMET - it's a genuine
# violation detection, not a heuristic. There is no equivalent for vests: this
# dataset has no explicit "bare torso / no vest" class, so a NO_VEST alert
# cannot be produced from this model alone (would need person-detection +
# containment logic - see safety_detector.py's docstring and TRAINING.md).
# Override the no_ppe fallback with NO_PPE_VIOLATION_TYPE, or add a NO_PPE
# value to the enum and run a migration - see SETUP_INSTRUCTIONS.md.
NO_PPE_VIOLATION_TYPE = os.getenv("NO_PPE_VIOLATION_TYPE", "NO_HELMET")
VIOLATION_TYPE_MAP = {
    "head": "NO_HELMET",
    "no_ppe": NO_PPE_VIOLATION_TYPE,
    "no-ppe": NO_PPE_VIOLATION_TYPE,
    "no_helmet": "NO_HELMET",
    "no-helmet": "NO_HELMET",
    "no_hardhat": "NO_HELMET",
    "no-hardhat": "NO_HELMET",
    "no_vest": "NO_VEST",
    "no-vest": "NO_VEST",
}

BOUNDARY = "buildsite360frame"
BANNER_HEIGHT = 26  # status strip drawn across the top of every frame


# --------------------------------------------------------------------------
# Model loading
# --------------------------------------------------------------------------

_model = None
_model_error: str | None = None
_model_lock = threading.Lock()


def load_model(model_path: Path = MODEL_PATH):
    """Load YOLOv8 weights once, lazily, and cache them.

    Returns None (and records the reason) when the weights are missing or
    ultralytics is not installed - the service degrades to a plain relay
    instead of refusing to start, so camera wiring stays testable while the
    model is still training.
    """
    global _model, _model_error

    with _model_lock:
        if _model is not None or _model_error is not None:
            return _model

        if not Path(model_path).exists():
            _model_error = (
                f"weights not found at {model_path} - train the model first "
                "(python scripts/train_model.py) or set YOLO_MODEL_PATH"
            )
            log.warning("Running WITHOUT detection: %s", _model_error)
            return None

        try:
            from ultralytics import YOLO

            _model = YOLO(str(model_path))
            log.info("Loaded YOLOv8 model %s (classes: %s)", model_path, list(get_class_names().values()))
        except Exception as exc:  # pragma: no cover - depends on local install
            _model_error = f"{type(exc).__name__}: {exc}"
            log.exception("Failed to load model at %s", model_path)
            return None

        return _model


def get_class_names() -> dict[int, str]:
    """The loaded model's real class id -> name map, falling back to CLASS_NAMES.

    ultralytics==8.0.0 (pinned in requirements.txt) has no `.names` on the YOLO
    wrapper itself - only on the underlying nn.Module (`model.model.names`).
    Checking the wrapper first keeps this working if that pin is ever upgraded.
    """
    return {i: n for i, n in _all_class_names().items() if str(n).strip().lower() not in HIDDEN_CLASSES}


def _all_class_names() -> dict[int, str]:
    """Every class the model knows, hidden ones included (for decoding ids)."""
    if _model is not None:
        names = getattr(_model, "names", None) or getattr(_model.model, "names", None)
        if names:
            return names
    return dict(enumerate(CLASS_NAMES))


# --------------------------------------------------------------------------
# Enrolled-worker cache + face matching
# --------------------------------------------------------------------------

# camera_id -> {"fetched_at": float, "ids": [...], "names": [...], "vectors": np.ndarray}
_worker_cache: dict[str, dict] = {}
_worker_cache_lock = threading.Lock()


def _fetch_enrolled_workers(camera_id: str) -> dict:
    """Fetch and L2-normalise enrolled-worker embeddings for camera_id's project.

    Node resolves camera -> project server-side (GET /api/internal/workers
    accepts cameraId directly) - this service never needs its own database
    access or to know which project a camera belongs to.
    """
    import numpy as np

    try:
        response = requests.get(
            f"{NODE_API_URL}/api/internal/workers",
            params={"cameraId": camera_id},
            headers={"X-Internal-Token": INTERNAL_TOKEN},
            timeout=10,
        )
        response.raise_for_status()
        workers = response.json()
    except requests.RequestException as exc:
        log.error("Failed to fetch enrolled workers for camera %s: %s", camera_id, exc)
        workers = []

    ids, names, vectors = [], [], []
    for worker in workers:
        embedding = worker.get("faceEmbedding")
        if not embedding:
            continue
        vector = np.array(embedding, dtype=np.float64)
        norm = np.linalg.norm(vector)
        if norm == 0:
            continue
        ids.append(worker["id"])
        names.append(worker.get("name", "Unknown"))
        vectors.append(vector / norm)

    return {
        "fetched_at": time.time(),
        "ids": ids,
        "names": names,
        "vectors": np.vstack(vectors) if vectors else None,
    }


def _get_enrolled_workers(camera_id: str) -> dict:
    with _worker_cache_lock:
        cached = _worker_cache.get(camera_id)
        if cached and (time.time() - cached["fetched_at"]) < WORKER_CACHE_TTL_SECONDS:
            return cached

    fresh = _fetch_enrolled_workers(camera_id)
    with _worker_cache_lock:
        _worker_cache[camera_id] = fresh
    return fresh


# Serialises use of the one shared ArcFace model: violation attribution runs
# on camera threads and the attendance scan on a request thread.
_face_lock = threading.Lock()


def match_enrolled_worker(face_crop, camera_id: str | None) -> tuple[str | None, str | None, float]:
    """Return (worker_id, worker_name, similarity) for the best enrolled match,
    or (None, None, 0.0) if no enrolled worker matches (or none are enrolled,
    or camera_id is unknown - a face can't be attributed to a project's
    workers without knowing which project it belongs to).
    """
    import numpy as np

    if not camera_id:
        return None, None, 0.0

    cache = _get_enrolled_workers(camera_id)
    if cache["vectors"] is None:
        return None, None, 0.0

    try:
        from deepface import DeepFace

        with _face_lock:
            embedding = DeepFace.represent(
                img_path=face_crop,
                model_name=FACE_MATCH_MODEL,
                detector_backend=FACE_MATCH_DETECTOR_BACKEND,
                enforce_detection=True,
            )
    except ValueError:
        return None, None, 0.0  # no face in the crop
    except Exception:
        log.exception("Face matching failed on a violation crop; treating as unmatched")
        return None, None, 0.0

    probe = np.array(embedding, dtype=np.float64)
    probe /= np.linalg.norm(probe)

    similarities = cache["vectors"] @ probe
    best_index = int(np.argmax(similarities))
    best_score = float(similarities[best_index])

    if best_score < FACE_MATCH_THRESHOLD:
        return None, None, best_score

    return cache["ids"][best_index], cache["names"][best_index], best_score


# --------------------------------------------------------------------------
# Camera source resolution
# --------------------------------------------------------------------------

def resolve_source(source: str) -> tuple[Any, str]:
    """Map a configured source string onto a cv2.VideoCapture argument.

    Returns (capture_argument, detected_type). The type is informational: it is
    surfaced on /cameras and /health so a misconfigured CAMERA_SOURCE is obvious
    without reading logs.
    """
    raw = str(source).strip()

    if raw == "":
        raise ValueError("camera source is empty")

    # Device index - "0", "1", ... (OpenCV wants an int, not the string).
    if re.fullmatch(r"\d+", raw):
        return int(raw), "device_index"

    lowered = raw.lower()
    if lowered.startswith(("http://", "https://")):
        return raw, "http"
    if lowered.startswith("rtsp://"):
        return raw, "rtsp"
    if lowered.startswith(("rtmp://", "udp://", "tcp://")):
        return raw, lowered.split("://", 1)[0]
    if raw.startswith("/dev/video"):
        return raw, "v4l2"

    path = Path(raw)
    if path.exists():
        return str(path), "file"

    # Unknown but non-empty: hand it to OpenCV anyway and let the open fail
    # loudly with the real source in the message.
    return raw, "unknown"


# --------------------------------------------------------------------------
# Detection worker
# --------------------------------------------------------------------------

@dataclass
class Detection:
    label: str
    confidence: float
    box: list[int]          # [x1, y1, x2, y2] in frame pixels
    hazard: bool
    worker_id: str | None = None
    worker_name: str | None = None
    # Stable per-person id across inferences (services/ppe_rules.IouTracker).
    track_id: int | None = None
    # Where the person's face is, when `box` is not their head (a NO_VEST
    # detection's box is the estimated torso).
    face_box: list[int] | None = None

    def as_dict(self) -> dict:
        return {
            "label": self.label,
            "confidence": round(self.confidence, 4),
            "box": self.box,
            "hazard": self.hazard,
            "workerId": self.worker_id,
            "workerName": self.worker_name,
            "trackId": self.track_id,
        }


@dataclass
class WorkerState:
    """Everything the HTTP layer reads. Guarded by CameraWorker._lock."""
    connected: bool = False
    last_error: str | None = None
    detections: list[Detection] = field(default_factory=list)
    frame_size: tuple[int, int] = (0, 0)
    frames_read: int = 0
    inferences: int = 0
    alerts_sent: int = 0
    alerts_suppressed: int = 0
    last_frame_at: float = 0.0
    last_inference_at: float = 0.0
    class_totals: Counter = field(default_factory=Counter)
    recent_alerts: deque = field(default_factory=lambda: deque(maxlen=20))


class CameraWorker:
    """Owns one camera: a background thread that reads, infers, annotates and alerts.

    One worker per distinct source. HTTP handlers never touch OpenCV - they read
    the most recent JPEG the worker produced, so any number of viewers can watch
    a camera while it is decoded exactly once.
    """

    def __init__(self, source: str, camera_id: str | None = None):
        self.source = source
        self.camera_id = camera_id or DEFAULT_CAMERA_ID
        self.capture_arg, self.source_type = resolve_source(source)

        self._lock = threading.Lock()
        self._stop = threading.Event()
        self._frame_event = threading.Condition()
        self._latest_jpeg: bytes | None = None
        self._latest_raw_jpeg: bytes | None = None
        self._frame_seq = 0
        self._cooldowns: dict[str, float] = {}
        self.state = WorkerState()
        # Set for a local device explicitly assigned to this camera (see
        # assign_device): it keeps running - and detecting - with no viewers,
        # until released or reassigned by a user.
        self.pinned = False
        # Listed by the Node API for always-on monitoring (see _monitor_loop).
        self.monitored = False
        self.zone: str | None = None
        self._tracker = IouTracker()
        # track id -> (worker_id, worker_name, checked_at): face matching is
        # done once per person, not on every inference (it is the slow part).
        self._track_identity: dict[int, tuple] = {}
        # Prefix for unidentified subject keys, so track ids restarting at 1
        # after a worker restart don't collide with earlier server cooldowns.
        self._session = secrets.token_hex(3)
        self._entrance_thread: threading.Thread | None = None
        self._recent_unknown: list = []  # [(embedding, seen_at)] for visitor de-dup
        # [(box, violation, alerted_at)] of unidentified alerts: a track can be
        # lost for a moment (occlusion, someone walking past) and come back
        # with a new id; the same violation in the same place within the
        # cooldown is that same person, not a new alert.
        self._recent_unidentified: list = []
        self._checked_in: dict[str, str] = {}  # worker_id -> YYYY-MM-DD
        self.started_at = time.time()
        self.last_viewer_at = time.time()

        # ultralytics==8.0.0's predict() only accepts a file path for `source=`
        # (an in-memory ndarray crashes - see _infer()); each worker gets its
        # own scratch file so concurrent cameras never overwrite each other's
        # in-flight frame.
        self._infer_frame_path = SERVICE_ROOT / "data" / "output" / f"_stream_frame_{id(self)}.jpg"
        self._infer_frame_path.parent.mkdir(parents=True, exist_ok=True)

        self._thread = threading.Thread(
            target=self._run, name=f"camera[{source}]", daemon=True
        )

    # -- lifecycle ---------------------------------------------------------

    def start(self) -> "CameraWorker":
        self._thread.start()
        return self

    def stop(self) -> None:
        self._stop.set()
        with self._frame_event:
            self._frame_event.notify_all()

    def join(self, timeout: float | None = None) -> None:
        self._thread.join(timeout)

    @property
    def alive(self) -> bool:
        return self._thread.is_alive() and not self._stop.is_set()

    # -- capture loop ------------------------------------------------------

    def _open(self):
        # CAP_FFMPEG is right for network/file sources.
        if self.source_type in ("rtsp", "http", "file", "rtmp", "udp", "tcp"):
            capture = cv2.VideoCapture(self.capture_arg, cv2.CAP_FFMPEG)
        elif self.source_type == "device_index" and os.name == "nt":
            # Windows: DirectShow first. OpenCV's default there (Media
            # Foundation) took ~24 s to open a plain USB camera - measured,
            # every time - past the Node API's 12 s first-frame timeout, so
            # the feed always failed; DirectShow opened it in under a second.
            # Fall back to the default for devices DirectShow can't open.
            capture = cv2.VideoCapture(self.capture_arg, cv2.CAP_DSHOW)
            if not capture.isOpened():
                capture.release()
                capture = cv2.VideoCapture(self.capture_arg)
        else:
            # Linux V4L2 and others: let OpenCV pick its native backend.
            capture = cv2.VideoCapture(self.capture_arg)

        # Keep the decoder from queueing stale frames: on a live feed we always
        # want the newest one, never a backlog.
        try:
            capture.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        except Exception:
            pass
        return capture

    def _run(self) -> None:
        model = load_model()
        inference_interval = 1.0 / INFERENCE_FPS if INFERENCE_FPS > 0 else 0.0
        last_inference = 0.0
        last_detections: list[Detection] = []

        while not self._stop.is_set():
            capture = None
            try:
                capture = self._open()
            except Exception as exc:
                self._set_error(f"open failed: {exc}")

            if capture is None or not capture.isOpened():
                self._set_error(f"cannot open source {self.source!r} ({self.source_type})")
                if capture is not None:
                    capture.release()
                if self._stop.wait(OPEN_RETRY_SECONDS):
                    break
                continue

            log.info("Camera open: %s (%s)", self.source, self.source_type)
            with self._lock:
                self.state.connected = True
                self.state.last_error = None

            failures = 0
            while not self._stop.is_set():
                grabbed, frame = capture.read()

                if not grabbed or frame is None:
                    # A file source that ran out is not an error - loop it, which
                    # makes recorded clips usable as a stand-in camera in demos.
                    if self.source_type == "file":
                        capture.set(cv2.CAP_PROP_POS_FRAMES, 0)
                        continue
                    failures += 1
                    if failures >= MAX_CONSECUTIVE_READ_FAILURES:
                        self._set_error("stream dropped; reconnecting")
                        break
                    time.sleep(0.1)
                    continue

                failures = 0
                frame = self._downscale(frame)

                now = time.time()
                if model is not None and (now - last_inference) >= inference_interval:
                    last_inference = now
                    try:
                        last_detections = self._infer(model, frame)
                        self._record_inference(last_detections)
                        self._maybe_alert(last_detections, frame)
                    except Exception:
                        log.exception("Inference failed on a frame; continuing")
                        last_detections = []

                self._publish(frame, last_detections)

                if STREAM_FPS > 0:
                    time.sleep(max(0.0, (1.0 / STREAM_FPS) - (time.time() - now)))

            capture.release()
            with self._lock:
                self.state.connected = False

            if not self._stop.is_set():
                time.sleep(OPEN_RETRY_SECONDS)

        log.info("Camera worker stopped: %s", self.source)

    # -- frame processing --------------------------------------------------

    @staticmethod
    def _downscale(frame):
        if FRAME_WIDTH <= 0 or frame.shape[1] <= FRAME_WIDTH:
            return frame
        scale = FRAME_WIDTH / frame.shape[1]
        return cv2.resize(frame, (FRAME_WIDTH, int(frame.shape[0] * scale)))

    def _infer(self, model, frame) -> list[Detection]:
        # See the comment on self._infer_frame_path in __init__: this version of
        # ultralytics evaluates `source or self.args.source` internally, and a
        # raw multi-element ndarray's truthiness is ambiguous (ValueError) - it
        # only accepts a real file path here, not an in-memory frame.
        cv2.imwrite(str(self._infer_frame_path), frame)
        detected = model.predict(source=str(self._infer_frame_path), conf=CONFIDENCE_THRESHOLD, verbose=False)[0]
        names = _all_class_names()

        # Same version gap: predict() returns a plain [N, 6] tensor
        # (x1, y1, x2, y2, conf, cls) per image here, not a Results object
        # with .boxes/.names (those don't exist in ultralytics==8.0.0).
        raw = []
        for x1, y1, x2, y2, confidence, cls_id in detected.tolist():
            label = str(names.get(int(cls_id), int(cls_id))).strip().lower()
            raw.append((label, float(confidence), [int(x1), int(y1), int(x2), int(y2)]))

        # Every head (bare) or helmet box is one person. Tracking them gives
        # each person a stable id, which is what tells two unidentified people
        # apart for alerting.
        frame_h, frame_w = frame.shape[:2]
        anchors = [(box, conf) for label, conf, box in raw if label in ("head", "helmet")]
        track_ids = self._tracker.update([box for box, _ in anchors])
        track_of = {tuple(box): tid for (box, _), tid in zip(anchors, track_ids)}

        detections: list[Detection] = []
        for label, confidence, box in raw:
            if label in HIDDEN_CLASSES:
                continue
            det = Detection(
                label=label,
                confidence=confidence,
                box=box,
                hazard=label in HAZARD_CLASSES,
                track_id=track_of.get(tuple(box)),
            )
            if det.hazard:
                self._attribute_worker(det, frame)
            detections.append(det)

        if VEST_CHECK:
            vests = [box for label, _, box in raw if label == "vest"]
            for miss in find_missing_vests(anchors, vests, frame_w, frame_h):
                det = Detection(
                    label="no_vest",
                    confidence=miss.confidence,
                    box=list(miss.torso_box),
                    hazard=True,
                    track_id=track_of.get(tuple(miss.head_box)),
                    face_box=list(miss.head_box),
                )
                self._attribute_worker(det, frame)
                detections.append(det)
        return detections

    def _attribute_worker(self, det: Detection, frame) -> None:
        """Match a hazard detection's face against this camera's enrolled workers.

        A hazard only remains a reportable violation once attributed to a
        specific enrolled worker (see the module docstring, "Per-worker face
        matching"). An unmatched detection is downgraded rather than dropped -
        it still shows on the annotated feed for situational awareness, just
        without counting toward alerts or the violation banner.
        """
        # Same person as an earlier inference: reuse who they were, instead of
        # running ArcFace again (matched tracks forever, unmatched ones are
        # retried every UNMATCHED_RETRY_SECONDS).
        if det.track_id is not None and det.track_id in self._track_identity:
            worker_id, worker_name, checked_at = self._track_identity[det.track_id]
            if worker_id or time.time() - checked_at < UNMATCHED_RETRY_SECONDS:
                det.worker_id, det.worker_name = worker_id, worker_name
                if not worker_id and not ALERT_UNIDENTIFIED:
                    det.hazard = False
                return

        x1, y1, x2, y2 = det.face_box or det.box
        height, width = frame.shape[:2]
        # A tight YOLO head box crops close to the skull; pad outward (more
        # below than around, to catch the jaw/chin) so the face detector
        # inside match_enrolled_worker has a normal-looking face to work with.
        pad_x = int((x2 - x1) * 0.4)
        pad_y = int((y2 - y1) * 0.6)
        crop = frame[max(0, y1 - pad_y):min(height, y2 + pad_y), max(0, x1 - pad_x):min(width, x2 + pad_x)]

        if crop.size == 0:
            if not ALERT_UNIDENTIFIED:
                det.hazard = False
            return

        worker_id, worker_name, _ = match_enrolled_worker(crop, self.camera_id)
        if det.track_id is not None:
            self._track_identity[det.track_id] = (worker_id, worker_name, time.time())
            if len(self._track_identity) > 500:  # long-running camera: forget old tracks
                for old in sorted(self._track_identity)[:250]:
                    self._track_identity.pop(old, None)
        if worker_id:
            det.worker_id = worker_id
            det.worker_name = worker_name
        elif not ALERT_UNIDENTIFIED:
            det.hazard = False

    def _annotate(self, frame, detections: list[Detection]):
        annotated = frame.copy()

        for det in detections:
            # A "head" detection that didn't match an enrolled worker is not a
            # reportable violation (det.hazard was already downgraded to False
            # for it in _attribute_worker), but it's still worth distinguishing
            # visually from a genuine no-PPE-on-an-enrolled-worker hazard.
            if det.label == "head" and not det.hazard:
                color = COLOR_UNIDENTIFIED
            else:
                color = CLASS_COLORS.get(det.label, COLOR_HAZARD if det.hazard else COLOR_SAFE)
            x1, y1, x2, y2 = det.box
            cv2.rectangle(annotated, (x1, y1), (x2, y2), color, 2)

            caption = f"{det.worker_name} {det.confidence:.2f}" if det.worker_name else f"{det.label} {det.confidence:.2f}"
            (tw, th), _ = cv2.getTextSize(caption, cv2.FONT_HERSHEY_SIMPLEX, 0.5, 1)
            # Keep the label inside the frame, and below the status banner, when
            # the box touches the top edge - otherwise the two overprint and
            # neither is readable.
            label_top = max(BANNER_HEIGHT, y1 - th - 6)
            cv2.rectangle(annotated, (x1, label_top), (x1 + tw + 6, label_top + th + 6), color, -1)
            cv2.putText(
                annotated, caption, (x1 + 3, label_top + th + 1),
                cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 1, cv2.LINE_AA,
            )

        hazards = sum(1 for d in detections if d.hazard)
        banner = "PPE VIOLATION" if hazards else ("MONITORING" if _model is not None else "NO MODEL")
        banner_color = COLOR_HAZARD if hazards else (COLOR_SAFE if _model is not None else COLOR_PERSON)
        cv2.rectangle(annotated, (0, 0), (annotated.shape[1], BANNER_HEIGHT), (32, 32, 32), -1)
        cv2.putText(
            annotated,
            f"{banner}  |  {len(detections)} detection(s)  |  {time.strftime('%H:%M:%S')}",
            (8, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.55, banner_color, 1, cv2.LINE_AA,
        )
        return annotated

    def _publish(self, frame, detections: list[Detection]) -> None:
        params = [int(cv2.IMWRITE_JPEG_QUALITY), JPEG_QUALITY]
        ok, annotated = cv2.imencode(".jpg", self._annotate(frame, detections), params)
        if not ok:
            log.warning("JPEG encode failed; dropping frame")
            return
        raw_ok, raw = cv2.imencode(".jpg", frame, params)

        with self._lock:
            self.state.frames_read += 1
            self.state.last_frame_at = time.time()
            self.state.frame_size = (frame.shape[1], frame.shape[0])

        with self._frame_event:
            self._latest_jpeg = annotated.tobytes()
            self._latest_raw_jpeg = raw.tobytes() if raw_ok else None
            self._frame_seq += 1
            self._frame_event.notify_all()

    def _record_inference(self, detections: list[Detection]) -> None:
        with self._lock:
            self.state.detections = detections
            self.state.inferences += 1
            self.state.last_inference_at = time.time()
            for det in detections:
                self.state.class_totals[det.label] += 1

    def _set_error(self, message: str) -> None:
        log.warning("[%s] %s", self.source, message)
        with self._lock:
            self.state.connected = False
            self.state.last_error = message

    # -- alerting ----------------------------------------------------------

    def _maybe_alert(self, detections: list[Detection], frame) -> None:
        """POST the highest-confidence hazard per (worker, violation type), rate-limited.

        A hazard matched to an enrolled worker is reported against that worker;
        an unmatched one is reported as unidentified (workerId null), unless
        ALERT_UNIDENTIFIED_VIOLATIONS=false, in which case `_attribute_worker`
        has already downgraded it to hazard=False. The Node API applies
        its own matching cooldown; this one exists so a busy site does not
        spend the whole frame budget on HTTP round-trips the server will only
        reject.
        """
        hazards = [d for d in detections if d.hazard and (d.worker_id or ALERT_UNIDENTIFIED)]
        if not hazards or not self.camera_id:
            return

        by_key: dict[tuple[str, str], Detection] = {}
        for det in hazards:
            violation = VIOLATION_TYPE_MAP.get(det.label, NO_PPE_VIOLATION_TYPE)
            # One key per person: the enrolled worker, else the tracked person.
            # So one bare head in view for a while alerts once per cooldown,
            # while a second unidentified person gets an alert of their own.
            subject = det.worker_id or (f"t{det.track_id}" if det.track_id is not None else "unidentified")
            key = (subject, violation)
            if key not in by_key or det.confidence > by_key[key].confidence:
                by_key[key] = det

        now = time.time()
        self._recent_unidentified = [r for r in self._recent_unidentified if now - r[2] < ALERT_COOLDOWN_SECONDS]
        for (worker_id, violation), det in by_key.items():
            if not det.worker_id and any(
                v == violation and iou(det.box, box) >= UNIDENTIFIED_SAME_SPOT_IOU for box, v, _ in self._recent_unidentified
            ):
                with self._lock:
                    self.state.alerts_suppressed += 1
                continue
            cooldown_key = f"{worker_id}:{violation}"
            last = self._cooldowns.get(cooldown_key, 0.0)
            if now - last < ALERT_COOLDOWN_SECONDS:
                with self._lock:
                    self.state.alerts_suppressed += 1
                continue
            self._cooldowns[cooldown_key] = now
            subject_key = None if det.worker_id else f"{self._session}-{worker_id}"
            if not det.worker_id:
                self._recent_unidentified.append((list(det.box), violation, now))
            self._post_alert(violation, det, frame, detections, subject_key)

    def _evidence_frame(self, frame, detections: list[Detection], offending: Detection):
        """The alert snapshot: every box drawn, the offending one called out, so
        a reviewer can see WHICH person the alert is about."""
        annotated = self._annotate(frame, detections)
        x1, y1, x2, y2 = offending.box
        cv2.rectangle(annotated, (x1 - 4, y1 - 4), (x2 + 4, y2 + 4), (0, 215, 255), 4)
        tag = f"ALERT: {VIOLATION_TYPE_MAP.get(offending.label, NO_PPE_VIOLATION_TYPE)}"
        (tw, th), _ = cv2.getTextSize(tag, cv2.FONT_HERSHEY_SIMPLEX, 0.6, 2)
        ty = min(annotated.shape[0] - 4, y2 + th + 10)
        cv2.rectangle(annotated, (x1 - 4, ty - th - 6), (x1 + tw + 4, ty + 4), (0, 215, 255), -1)
        cv2.putText(annotated, tag, (x1, ty), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (20, 20, 20), 2, cv2.LINE_AA)
        return annotated

    def _post_alert(self, violation_type: str, detection: Detection, frame, detections: list[Detection] | None = None, subject_key: str | None = None) -> None:
        if not INTERNAL_TOKEN:
            log.error("X_INTERNAL_TOKEN is not set; cannot report %s", violation_type)
            return

        evidence = self._evidence_frame(frame, detections or [detection], detection)
        ok, encoded = cv2.imencode(".jpg", evidence, [int(cv2.IMWRITE_JPEG_QUALITY), 82])
        if not ok:
            log.error("Could not encode alert frame for %s", violation_type)
            return

        payload = {
            "cameraId": self.camera_id,
            "workerId": detection.worker_id,
            "violationType": violation_type,
            "confidence": round(detection.confidence, 4),
            "frameImageBase64": base64.b64encode(encoded.tobytes()).decode("ascii"),
        }
        if subject_key:
            payload["subjectKey"] = subject_key

        try:
            response = requests.post(
                f"{NODE_API_URL}/api/internal/safety-alert",
                json=payload,
                headers={"X-Internal-Token": INTERNAL_TOKEN},
                timeout=15,
            )
        except requests.RequestException as exc:
            log.error("Alert POST failed for %s: %s", violation_type, exc)
            return

        record = {
            "violationType": violation_type,
            "label": detection.label,
            "confidence": round(detection.confidence, 4),
            "workerId": detection.worker_id,
            "workerName": detection.worker_name,
            "at": time.time(),
            "status": response.status_code,
        }

        if response.status_code == 202:
            log.info("Alert %s for %s suppressed by server cooldown", violation_type, detection.worker_name)
            with self._lock:
                self.state.alerts_suppressed += 1
            return
        if response.status_code >= 400:
            log.error(
                "Alert %s rejected (%s): %s",
                violation_type, response.status_code, response.text[:200],
            )
            return

        log.info(
            "Reported %s (%.2f) for %s on camera %s",
            violation_type, detection.confidence, detection.worker_name, self.camera_id,
        )
        with self._lock:
            self.state.alerts_sent += 1
            self.state.recent_alerts.appendleft(record)

    # -- entrance attendance + unknown visitors ----------------------------

    def set_zone(self, zone: str | None) -> None:
        """Called by the monitor: ENTRANCE cameras also run the face loop."""
        self.zone = zone
        if (
            zone == "ENTRANCE"
            and ENTRANCE_ATTENDANCE
            and self.camera_id
            and (self._entrance_thread is None or not self._entrance_thread.is_alive())
        ):
            self._entrance_thread = threading.Thread(
                target=self._entrance_loop, name=f"entrance[{self.source}]", daemon=True
            )
            self._entrance_thread.start()
            log.info("Entrance attendance running on camera %s", self.camera_id)

    def _entrance_loop(self) -> None:
        import numpy as np

        seq = -1
        while not self._stop.wait(ENTRANCE_FACE_INTERVAL):
            if self.zone != "ENTRANCE":
                return
            seq, jpeg = self.latest_raw_frame(seq, timeout=2.0)
            if jpeg is None:
                continue
            frame = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
            if frame is None:
                continue
            try:
                self._check_entrance_face(frame, jpeg)
            except Exception:
                log.exception("Entrance face check failed on camera %s", self.camera_id)

    def _check_entrance_face(self, frame, jpeg: bytes) -> None:
        probe = _embed_face(frame)
        if probe is None:
            return
        enrolled = _get_enrolled_workers(self.camera_id)
        best_id, best_name, best_score = None, None, None
        if enrolled["vectors"] is not None:
            sims = enrolled["vectors"] @ probe
            i = int(sims.argmax())
            best_id, best_name, best_score = enrolled["ids"][i], enrolled["names"][i], float(sims[i])

        if best_id and best_score >= FACE_MATCH_THRESHOLD:
            today = time.strftime("%Y-%m-%d")
            if self._checked_in.get(best_id) == today:
                return
            status = _record_checkin(best_id, best_score)
            if status in ("checked_in", "already_checked_in"):
                self._checked_in[best_id] = today
            log.info("Entrance: %s -> %s (%.3f)", best_name, status, best_score)
            return

        if _report_unknown_visitor(self.camera_id, probe, jpeg, best_score, self._recent_unknown):
            log.info("Entrance: unknown face logged on camera %s (closest %.3f)", self.camera_id, best_score or -1)

    # -- readers used by the HTTP layer ------------------------------------

    def frames(self, annotate: bool = True):
        """Yield JPEG bytes as they are produced, newest-only (no backlog)."""
        last_seen = -1
        self.last_viewer_at = time.time()

        while not self._stop.is_set():
            with self._frame_event:
                # Wait for a frame newer than the one this viewer already got.
                if self._frame_seq == last_seen:
                    self._frame_event.wait(timeout=5.0)
                if self._frame_seq == last_seen:
                    continue  # timed out: loop so a stopped worker can exit
                last_seen = self._frame_seq
                payload = self._latest_jpeg if annotate else (self._latest_raw_jpeg or self._latest_jpeg)

            if payload:
                self.last_viewer_at = time.time()
                yield payload

    def latest_raw_frame(self, after_seq: int = -1, timeout: float = 2.0) -> tuple[int, bytes | None]:
        """(seq, JPEG) of the newest unannotated frame newer than `after_seq`.

        Waits up to `timeout` for one; returns (after_seq, None) if none came.
        Counts as viewing, so an unpinned worker isn't reaped mid-scan.
        """
        self.last_viewer_at = time.time()
        with self._frame_event:
            if self._frame_seq == after_seq:
                self._frame_event.wait(timeout=timeout)
            if self._frame_seq == after_seq:
                return after_seq, None
            return self._frame_seq, (self._latest_raw_jpeg or self._latest_jpeg)

    def snapshot(self) -> dict:
        with self._lock:
            state = self.state
            detections = [d.as_dict() for d in state.detections]
            counts = Counter(d["label"] for d in detections)
            return {
                "source": self.source,
                "sourceType": self.source_type,
                "cameraId": self.camera_id,
                "connected": state.connected,
                "modelLoaded": _model is not None,
                "modelError": _model_error,
                "lastError": state.last_error,
                "frameSize": {"width": state.frame_size[0], "height": state.frame_size[1]},
                "detections": detections,
                "counts": {name: counts.get(name, 0) for name in get_class_names().values()},
                "hazardCount": sum(1 for d in detections if d["hazard"]),
                "confidenceThreshold": CONFIDENCE_THRESHOLD,
                "framesRead": state.frames_read,
                "inferences": state.inferences,
                "alertsSent": state.alerts_sent,
                "alertsSuppressed": state.alerts_suppressed,
                "classTotals": dict(state.class_totals),
                "recentAlerts": list(state.recent_alerts),
                "lastFrameAt": state.last_frame_at,
                "lastInferenceAt": state.last_inference_at,
                "uptimeSeconds": round(time.time() - self.started_at, 1),
                "monitored": self.monitored,
                "zone": self.zone,
                "vestCheck": VEST_CHECK,
            }


# --------------------------------------------------------------------------
# Worker registry
# --------------------------------------------------------------------------

_workers: dict[str, CameraWorker] = {}
_workers_lock = threading.Lock()


class DeviceNotAssigned(Exception):
    """A local device (webcam) is not assigned to the requested camera."""

    def __init__(self, source: str, holder_camera_id: str | None):
        super().__init__(source)
        self.source = source
        self.holder_camera_id = holder_camera_id


def _device_workers_locked(resolved: str) -> list[tuple[str, CameraWorker]]:
    """Live workers currently holding local device `resolved`. Caller holds the lock."""
    return [
        (k, w) for k, w in _workers.items()
        if w.alive and w.source == resolved and w.source_type == "device_index"
    ]


def _resolve(source: str | None) -> tuple[str, str]:
    resolved = (source or CAMERA_SOURCE).strip()
    try:
        _, source_type = resolve_source(resolved)
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    return resolved, source_type


def _start_worker_locked(resolved: str, camera_id: str | None, key: str) -> CameraWorker:
    """Create, start and register a worker. Caller holds the lock."""
    if len(_workers) >= MAX_WORKERS:
        _reap_locked()
        if len(_workers) >= MAX_WORKERS:
            raise HTTPException(503, f"Too many active cameras (max {MAX_WORKERS})")
    try:
        worker = CameraWorker(resolved, camera_id).start()
    except ValueError as exc:
        raise HTTPException(400, str(exc)) from exc
    _workers[key] = worker
    return worker


def get_worker(source: str | None = None, camera_id: str | None = None) -> CameraWorker:
    """Return the worker for `source`, starting it on first use.

    A local device (webcam index) is different: it can be opened by only one
    capture at a time, and several Camera rows - in different projects - may
    point at the same laptop webcam. Which camera gets it is the user's
    decision, made explicitly through assign_device(). Viewing or polling a
    camera never moves the device, so pausing or stopping one feed cannot
    silently hand the webcam to another. Raises DeviceNotAssigned when the
    device is not assigned to this camera.
    """
    resolved, source_type = _resolve(source)
    key = f"{resolved}|{camera_id or DEFAULT_CAMERA_ID or ''}"

    with _workers_lock:
        worker = _workers.get(key)
        if worker is not None and worker.alive:
            return worker

        if source_type == "device_index":
            holders = _device_workers_locked(resolved)
            # A real camera needs an explicit assignment. The cameraless dev
            # fallback (CAMERA_SOURCE, no cameraId) may use a *free* device.
            if camera_id or holders:
                holder = holders[0][1].camera_id if holders else None
                raise DeviceNotAssigned(resolved, holder)

        return _start_worker_locked(resolved, camera_id, key)


def assign_device(source: str, camera_id: str) -> CameraWorker:
    """Give local device `source` to `camera_id`, stopping whichever camera held it."""
    resolved, source_type = _resolve(source)
    if source_type != "device_index":
        raise HTTPException(400, f"{resolved!r} is not a local device")
    if not camera_id:
        raise HTTPException(400, "cameraId is required")
    key = f"{resolved}|{camera_id}"

    with _workers_lock:
        current = _workers.get(key)
        if current is not None and current.alive:
            current.pinned = True
            # Re-assigning counts as starting the feed again: clear its alert
            # cooldowns so the next violation alerts at once. (A freshly
            # created worker below starts with none.)
            current._cooldowns.clear()
            return current
        previous = [w for k, w in _device_workers_locked(resolved) if k != key]
        for k, w in list(_workers.items()):
            if w in previous:
                w.stop()
                _workers.pop(k, None)
        if previous:
            log.info("Reassigning device %s to camera %s", resolved, camera_id)

    # Wait outside the lock for the previous holder to release the device;
    # otherwise the new worker's first open fails and it only retries after
    # OPEN_RETRY_SECONDS.
    for old in previous:
        old.join(timeout=5.0)

    with _workers_lock:
        worker = _start_worker_locked(resolved, camera_id, key)
        worker.pinned = True
        log.info("Device %s assigned to camera %s", resolved, camera_id)
        return worker


def release_device(source: str, camera_id: str) -> bool:
    """Stop `camera_id`'s use of local device `source`. False if it did not hold it."""
    resolved, _ = _resolve(source)
    key = f"{resolved}|{camera_id}"
    with _workers_lock:
        worker = _workers.pop(key, None)
    if worker is None:
        return False
    worker.stop()
    worker.join(timeout=5.0)
    log.info("Device %s released by camera %s", resolved, camera_id)
    return True


def list_devices() -> list[dict]:
    """Which camera currently holds each local device."""
    with _workers_lock:
        return [
            {
                "source": w.source,
                "cameraId": w.camera_id,
                "connected": w.state.connected,
                "pinned": w.pinned,
            }
            for _, w in _workers.items()
            if w.alive and w.source_type == "device_index"
        ]


def _reap_locked() -> None:
    """Drop dead workers and ones nobody has watched recently. Caller holds the lock."""
    now = time.time()
    for key, worker in list(_workers.items()):
        idle = now - worker.last_viewer_at
        if worker.alive and worker.pinned:
            continue
        if not worker.alive or idle > IDLE_SHUTDOWN_SECONDS:
            worker.stop()
            _workers.pop(key, None)
            log.info("Reaped camera worker: %s (idle %.0fs)", worker.source, idle)


def _reaper() -> None:
    while True:
        time.sleep(30)
        with _workers_lock:
            _reap_locked()


threading.Thread(target=_reaper, name="worker-reaper", daemon=True).start()


def _fetch_monitored_cameras() -> list[dict] | None:
    try:
        response = requests.get(
            f"{NODE_API_URL}/api/internal/cameras",
            headers={"X-Internal-Token": INTERNAL_TOKEN},
            timeout=10,
        )
        response.raise_for_status()
        return response.json()
    except requests.RequestException as exc:
        log.warning("Could not fetch the camera list for monitoring: %s", exc)
        return None


def _monitor_loop() -> None:
    """Keep a worker running for every camera the API lists.

    Monitored workers are pinned, so the idle reaper leaves them alone; a
    camera that disappears from the list (deleted, project completed) is
    unpinned and reaped once nobody is watching it.
    """
    while True:
        cameras = _fetch_monitored_cameras()
        if cameras is not None:
            wanted: set[str] = set()
            for cam in cameras:
                key = f"{cam['source'].strip()}|{cam['id']}"
                wanted.add(key)
                try:
                    worker = get_worker(cam["source"], cam["id"])
                except Exception as exc:  # bad source, worker limit...
                    log.warning("Monitor: cannot start camera %s: %s", cam.get("name") or cam["id"], exc)
                    continue
                if not worker.monitored:
                    log.info("Monitoring camera %s (%s)", cam.get("name") or cam["id"], cam.get("zone"))
                worker.monitored = True
                worker.pinned = True
                worker.set_zone(cam.get("zone"))
            with _workers_lock:
                for key, worker in list(_workers.items()):
                    if worker.monitored and key not in wanted:
                        worker.monitored = False
                        worker.pinned = False
                        log.info("Camera %s no longer listed; it will stop when idle", worker.camera_id)
        time.sleep(MONITOR_REFRESH_SECONDS)


def _report_unknown_visitor(camera_id: str | None, probe, jpeg: bytes, closest: float | None, recent: list) -> bool:
    """POST an unrecognised face to the API's unknown-visitor log, once per visit.

    `recent` holds (embedding, seen_at) of faces already logged by this camera;
    a face similar to one of them within UNKNOWN_VISITOR_REPEAT_SECONDS is the
    same visitor and is not logged again. The embedding stays in this process's
    memory only - the API stores just the snapshot.
    """
    if not camera_id or not INTERNAL_TOKEN:
        return False
    now = time.time()
    recent[:] = [(v, t) for v, t in recent if now - t < UNKNOWN_VISITOR_REPEAT_SECONDS]
    for vector, _ in recent:
        if float(vector @ probe) >= UNKNOWN_SAME_PERSON_SIMILARITY:
            return False
    payload = {
        "cameraId": camera_id,
        "frameImageBase64": base64.b64encode(jpeg).decode("ascii"),
        "closestSimilarity": None if closest is None else round(float(max(-1.0, min(1.0, closest))), 4),
    }
    try:
        response = requests.post(
            f"{NODE_API_URL}/api/internal/unknown-visitor",
            json=payload,
            headers={"X-Internal-Token": INTERNAL_TOKEN},
            timeout=15,
        )
    except requests.RequestException as exc:
        log.error("Unknown visitor POST failed: %s", exc)
        return False
    if response.status_code != 201:
        log.error("Unknown visitor rejected (%s): %s", response.status_code, response.text[:200])
        return False
    recent.append((probe, now))
    return True


def require_internal_token(x_internal_token: str | None = Header(default=None)) -> None:
    """Every endpoint except /health needs the shared secret the Node API sends.

    The service binds to 127.0.0.1, but that alone is not enough once it is
    exposed through a tunnel for a demo: /attendance/scan writes check-ins and
    /stream shows camera feeds. Constant-time compare; fails closed when the
    secret is not configured.
    """
    if not INTERNAL_TOKEN:
        raise HTTPException(500, "X_INTERNAL_TOKEN is not configured on the detection service")
    if not x_internal_token or not hmac.compare_digest(x_internal_token.encode(), INTERNAL_TOKEN.encode()):
        raise HTTPException(401, "Invalid or missing X-Internal-Token")


INTERNAL_ONLY = [Depends(require_internal_token)]


# --------------------------------------------------------------------------
# HTTP API
# --------------------------------------------------------------------------

def _warm_up() -> None:
    """Pay the one-off start-up costs before the first viewer does.

    The first YOLO inference (~10 s on CPU) and the first face match - which
    imports TensorFlow and loads ArcFace (~10 s) - both run inside a camera's
    capture thread before its first frame is published. Cold, that delays the
    first frame past the Node API's 12 s first-frame timeout, so the first
    stream after every restart failed with 504. Done once here instead, in the
    background, so start-up itself is not delayed.
    """
    model = load_model()
    if model is not None:
        try:
            import numpy as np

            blank = SERVICE_ROOT / "data" / "output" / "_warmup.jpg"
            blank.parent.mkdir(parents=True, exist_ok=True)
            cv2.imwrite(str(blank), np.zeros((480, 640, 3), dtype=np.uint8))
            # Same call shape as CameraWorker._infer (8.0.0 needs a file path).
            model.predict(source=str(blank), conf=CONFIDENCE_THRESHOLD, verbose=False)
        except Exception:
            log.exception("YOLO warm-up failed; the first inference will be slower")
    try:
        from deepface import DeepFace

        DeepFace.build_model(FACE_MATCH_MODEL)
    except Exception as exc:
        log.warning("Face-match warm-up skipped (%s); the first match will be slower", exc)
    log.info("Warm-up complete: model and face matching are ready")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    load_model()
    threading.Thread(target=_warm_up, name="warm-up", daemon=True).start()
    if ALWAYS_ON_MONITORING and INTERNAL_TOKEN:
        threading.Thread(target=_monitor_loop, name="camera-monitor", daemon=True).start()
        log.info("Always-on monitoring enabled (refresh every %.0fs)", MONITOR_REFRESH_SECONDS)
    log.info(
        "safety_stream ready on :%s (default source=%r type=%s, conf=%.2f, model=%s)",
        STREAM_PORT, CAMERA_SOURCE, CAMERA_TYPE, CONFIDENCE_THRESHOLD,
        "loaded" if _model is not None else f"MISSING ({_model_error})",
    )

    yield

    # Stop every capture thread on shutdown, or uvicorn hangs waiting on cameras
    # that are still reconnecting.
    with _workers_lock:
        for worker in _workers.values():
            worker.stop()
        _workers.clear()


app = FastAPI(
    title="BuildSite360 Safety Stream",
    description="Annotated MJPEG stream and live PPE detections.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[o.strip() for o in os.getenv("CORS_ORIGIN", "*").split(",")],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/health")
def health() -> dict:
    return {
        "status": "ok",
        "modelLoaded": _model is not None,
        "modelPath": str(MODEL_PATH),
        "modelError": _model_error,
        "defaultSource": CAMERA_SOURCE,
        "cameraType": CAMERA_TYPE,
        "confidenceThreshold": CONFIDENCE_THRESHOLD,
        "classes": list(get_class_names().values()),
        "activeCameras": len(_workers),
        "monitoredCameras": sum(1 for w in list(_workers.values()) if w.monitored),
        "alwaysOn": ALWAYS_ON_MONITORING,
        "vestCheck": VEST_CHECK,
        "entranceAttendance": ENTRANCE_ATTENDANCE,
    }


@app.get("/stream", dependencies=INTERNAL_ONLY)
def stream(
    source: str | None = Query(None, description="Camera source; defaults to CAMERA_SOURCE"),
    camera_id: str | None = Query(None, alias="cameraId"),
    annotate: bool = Query(True, description="Draw detection boxes on the frames"),
):
    """multipart/x-mixed-replace MJPEG - drop straight into an <img src>."""
    try:
        worker = get_worker(source, camera_id)
    except DeviceNotAssigned as exc:
        return JSONResponse(
            {"error": f"device {exc.source} is not assigned to this camera", "holderCameraId": exc.holder_camera_id},
            status_code=409,
        )

    def generate():
        try:
            for jpeg in worker.frames(annotate=annotate):
                yield (
                    b"--" + BOUNDARY.encode() + b"\r\n"
                    b"Content-Type: image/jpeg\r\n"
                    b"Content-Length: " + str(len(jpeg)).encode() + b"\r\n\r\n"
                    + jpeg + b"\r\n"
                )
        except GeneratorExit:  # viewer went away
            raise
        except Exception:
            log.exception("Stream generator failed for %s", worker.source)

    return StreamingResponse(
        generate(),
        media_type=f"multipart/x-mixed-replace; boundary={BOUNDARY}",
        headers={"Cache-Control": "no-store, no-cache, must-revalidate", "Pragma": "no-cache"},
    )


@app.get("/detections/latest", dependencies=INTERNAL_ONLY)
def detections_latest(
    source: str | None = Query(None),
    camera_id: str | None = Query(None, alias="cameraId"),
):
    """Current detections, per-class counts and recent alerts for one camera."""
    try:
        worker = get_worker(source, camera_id)
    except DeviceNotAssigned as exc:
        # Same shape as a disconnected worker's snapshot, so callers need no
        # special case - the device is simply not assigned to this camera.
        return JSONResponse({
            "source": exc.source,
            "sourceType": "device_index",
            "cameraId": camera_id,
            "connected": False,
            "modelLoaded": _model is not None,
            "modelError": _model_error,
            "lastError": f"device {exc.source} is not assigned to this camera",
            "frameSize": {"width": 0, "height": 0},
            "detections": [],
            "counts": {name: 0 for name in get_class_names().values()},
            "hazardCount": 0,
        })
    return JSONResponse(worker.snapshot())


@app.get("/devices", dependencies=INTERNAL_ONLY)
def devices() -> dict:
    """Local devices and the camera each is assigned to."""
    return {"devices": list_devices()}


@app.post("/devices/assign", dependencies=INTERNAL_ONLY)
def devices_assign(
    source: str = Query(...),
    camera_id: str = Query(..., alias="cameraId"),
) -> dict:
    """Assign a local device to a camera, moving it from any other camera."""
    worker = assign_device(source, camera_id)
    return {"source": worker.source, "cameraId": worker.camera_id}


@app.post("/devices/release", dependencies=INTERNAL_ONLY)
def devices_release(
    source: str = Query(...),
    camera_id: str = Query(..., alias="cameraId"),
) -> dict:
    """Free a local device held by this camera."""
    return {"released": release_device(source, camera_id)}


# --------------------------------------------------------------------------
# On-demand attendance scan ("Detect & mark attendance" in the app)
# --------------------------------------------------------------------------

def _embed_face(frame):
    """L2-normalised ArcFace embedding of the face in `frame`, or None if no face."""
    import numpy as np
    from deepface import DeepFace

    try:
        with _face_lock:
            embedding = DeepFace.represent(
                img_path=frame,
                model_name=FACE_MATCH_MODEL,
                detector_backend=FACE_MATCH_DETECTOR_BACKEND,
                enforce_detection=True,
            )
    except ValueError:
        return None  # no face in this frame
    vector = np.array(embedding, dtype=np.float64)
    norm = np.linalg.norm(vector)
    return vector / norm if norm else None


def _record_checkin(worker_id: str, confidence: float) -> str:
    """POST a check-in to the Node API. Returns checked_in | already_checked_in | error.

    Same endpoint as services/attendance_detector.py, so the server's
    one-check-in-per-worker-per-day rule and live socket update both apply.
    """
    try:
        response = requests.post(
            f"{NODE_API_URL}/api/internal/attendance-record",
            json={"workerId": worker_id, "confidence": round(float(confidence), 4)},
            headers={"X-Internal-Token": INTERNAL_TOKEN},
            timeout=15,
        )
    except requests.RequestException as exc:
        log.error("Attendance check-in POST failed: %s", exc)
        return "error"
    if response.status_code == 201:
        return "checked_in"
    if response.status_code == 200 and response.json().get("duplicate"):
        return "already_checked_in"
    log.error("Attendance check-in rejected (%s): %s", response.status_code, response.text[:200])
    return "error"


@app.post("/attendance/scan", dependencies=INTERNAL_ONLY)
def attendance_scan(
    source: str = Query(...),
    camera_id: str = Query(..., alias="cameraId"),
    seconds: float = Query(12.0, ge=3.0, le=30.0),
):
    """Look for enrolled workers' faces on a camera for `seconds`, and check them in.

    Reads the frames this service is already decoding for the camera - it
    never opens the device a second time - so for a laptop webcam the webcam
    must be assigned to this camera first. The enrolled-worker list is
    fetched fresh (not the 5-minute alert cache), so a worker enrolled a
    moment ago is recognised. Stops early once every enrolled worker matched.
    """
    import numpy as np

    try:
        worker = get_worker(source, camera_id)
    except DeviceNotAssigned as exc:
        return JSONResponse(
            {"error": f"device {exc.source} is not assigned to this camera", "holderCameraId": exc.holder_camera_id},
            status_code=409,
        )

    enrolled = _fetch_enrolled_workers(camera_id)
    result = {
        "threshold": FACE_MATCH_THRESHOLD,
        "enrolledWorkers": len(enrolled["ids"]),
        "framesChecked": 0,
        "facesSeen": 0,
        "closestUnmatched": None,
        "matches": [],
        "unknownVisitorsLogged": 0,
    }
    if enrolled["vectors"] is None:
        return result

    matched: dict[str, dict] = {}
    seq = -1
    deadline = time.time() + seconds
    while time.time() < deadline and len(matched) < len(enrolled["ids"]):
        seq, jpeg = worker.latest_raw_frame(seq, timeout=min(2.0, max(0.1, deadline - time.time())))
        if jpeg is None:
            continue
        frame = cv2.imdecode(np.frombuffer(jpeg, np.uint8), cv2.IMREAD_COLOR)
        if frame is None:
            continue
        result["framesChecked"] += 1

        probe = _embed_face(frame)
        if probe is None:
            continue
        result["facesSeen"] += 1

        similarities = enrolled["vectors"] @ probe
        best = int(np.argmax(similarities))
        score = float(similarities[best])
        if score < FACE_MATCH_THRESHOLD:
            result["closestUnmatched"] = max(result["closestUnmatched"] or -1.0, round(score, 4))
            # Shares the camera's de-dup list, so a visitor seen by the scan
            # and the entrance loop is logged once.
            if _report_unknown_visitor(camera_id, probe, jpeg, score, worker._recent_unknown):
                result["unknownVisitorsLogged"] += 1
            continue

        worker_id = enrolled["ids"][best]
        if worker_id not in matched:
            matched[worker_id] = {
                "workerId": worker_id,
                "name": enrolled["names"][best],
                "confidence": round(score, 4),
                "status": _record_checkin(worker_id, score),
            }
            log.info("Attendance scan: %s -> %s (%.4f)", enrolled["names"][best], matched[worker_id]["status"], score)

    result["matches"] = list(matched.values())
    return result


@app.get("/stats", dependencies=INTERNAL_ONLY)
def stats() -> dict:
    with _workers_lock:
        workers = list(_workers.values())
    return {
        "modelLoaded": _model is not None,
        "cameras": [w.snapshot() for w in workers],
    }


@app.get("/cameras", dependencies=INTERNAL_ONLY)
def cameras() -> dict:
    with _workers_lock:
        return {
            "active": [
                {
                    "source": w.source,
                    "sourceType": w.source_type,
                    "cameraId": w.camera_id,
                    "connected": w.state.connected,
                    "alive": w.alive,
                    "uptimeSeconds": round(time.time() - w.started_at, 1),
                }
                for w in _workers.values()
            ]
        }


if __name__ == "__main__":
    import uvicorn

    # Loopback by default: the browser reaches this only through the Node
    # proxy, which is where access control lives (routes/safetyDetection.js).
    uvicorn.run(app, host=os.getenv("STREAM_HOST", "127.0.0.1"), port=STREAM_PORT)
