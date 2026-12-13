"""PPE rules on top of raw YOLO boxes: who is missing a vest, and who is who.

Pure functions (no OpenCV, no model), so they can be unit-tested and explained
on their own. Used by safety_stream.CameraWorker.

Why a heuristic for vests
-------------------------
The trained detector (models/best.pt) has three classes: helmet, vest, head.
"head" is a bare head, so NO_HELMET comes straight from the model. There is
no "bare torso" class and no "person" class, so a missing vest can't be read
off the model directly. Instead every head or helmet box is treated as one
person, a torso region is estimated below it from the head's size, and if no
detected vest overlaps that region the person is flagged NO_VEST.

Guard rails, so it only fires when it can actually judge:
  * the head box must be at least MIN_HEAD_PX tall (far-away people are skipped);
  * the whole estimated torso must lie inside the frame (a close-up that cuts
    off at the shoulders is skipped, not flagged).
It is still a heuristic: a vest the model fails to detect (occluded, unusual
colour) reads as "no vest". See docs/ai/AI_VERIFICATION.md for measured results.
"""
from __future__ import annotations

from dataclasses import dataclass

# Torso estimate relative to the head box (w, h = head width/height):
#   x: head centre +- TORSO_HALF_WIDTH * w
#   y: from the head's bottom edge down TORSO_HEIGHT * h
TORSO_HALF_WIDTH = 1.4
TORSO_HEIGHT = 3.0
MIN_HEAD_PX = 18
# A vest "covers" the torso when this share of the vest box lies inside it,
# or this share of the torso is covered by the vest.
MIN_VEST_OVERLAP = 0.25


def area(box) -> float:
    x1, y1, x2, y2 = box
    return max(0.0, x2 - x1) * max(0.0, y2 - y1)


def intersection(a, b) -> float:
    x1, y1 = max(a[0], b[0]), max(a[1], b[1])
    x2, y2 = min(a[2], b[2]), min(a[3], b[3])
    return area((x1, y1, x2, y2)) if x2 > x1 and y2 > y1 else 0.0


def iou(a, b) -> float:
    inter = intersection(a, b)
    union = area(a) + area(b) - inter
    return inter / union if union > 0 else 0.0


def torso_region(head_box, frame_w: int, frame_h: int):
    """Estimated torso box under a head box, or None if it can't be judged."""
    x1, y1, x2, y2 = head_box
    w, h = x2 - x1, y2 - y1
    if h < MIN_HEAD_PX or w <= 0:
        return None
    cx = (x1 + x2) / 2
    torso = (cx - TORSO_HALF_WIDTH * w, y2, cx + TORSO_HALF_WIDTH * w, y2 + TORSO_HEIGHT * h)
    if torso[0] < 0 or torso[2] > frame_w or torso[3] > frame_h:
        return None  # torso (partly) out of frame: can't tell, don't guess
    return tuple(int(v) for v in torso)


def has_vest(torso, vest_boxes) -> bool:
    torso_area = area(torso)
    for vest in vest_boxes:
        inter = intersection(torso, vest)
        if inter <= 0:
            continue
        if inter / max(area(vest), 1.0) >= MIN_VEST_OVERLAP or inter / max(torso_area, 1.0) >= MIN_VEST_OVERLAP:
            return True
    return False


@dataclass
class MissingVest:
    head_box: tuple
    torso_box: tuple
    confidence: float  # the head/helmet detection's confidence


def find_missing_vests(heads, vests, frame_w: int, frame_h: int) -> list[MissingVest]:
    """heads: [(box, confidence)] for every head AND helmet box (one per person).
    vests: [box]. Returns the people whose estimated torso has no vest."""
    missing = []
    for box, conf in heads:
        torso = torso_region(box, frame_w, frame_h)
        if torso is None:
            continue
        if not has_vest(torso, vests):
            missing.append(MissingVest(tuple(box), torso, conf))
    return missing


class IouTracker:
    """Gives each head box a stable id across consecutive inferences.

    Greedy IoU matching: a box continues the track it overlaps most (IoU >=
    match_iou) from the previous few inferences; otherwise it starts a new
    track. Tracks unseen for max_missed inferences are dropped.

    This is what lets unidentified people be told apart: two different bare
    heads get two track ids, so each gets its own alert, while one person
    standing in view keeps one id and is alerted once per cooldown.
    """

    def __init__(self, match_iou: float = 0.3, max_missed: int = 8):
        self.match_iou = match_iou
        self.max_missed = max_missed
        self._next_id = 1
        self._tracks: dict[int, dict] = {}  # id -> {"box": box, "missed": n}

    def update(self, boxes) -> list[int]:
        ids: list[int] = []
        free = set(self._tracks)
        for box in boxes:
            best, best_iou = None, self.match_iou
            for tid in free:
                score = iou(box, self._tracks[tid]["box"])
                if score >= best_iou:
                    best, best_iou = tid, score
            if best is None:
                best = self._next_id
                self._next_id += 1
            else:
                free.discard(best)
            self._tracks[best] = {"box": box, "missed": 0}
            ids.append(best)
        for tid in free:
            self._tracks[tid]["missed"] += 1
            if self._tracks[tid]["missed"] > self.max_missed:
                del self._tracks[tid]
        return ids
