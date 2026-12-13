"""PPE verification: run the trained detector + the app's violation rules on a
folder of images.

Uses exactly the rules safety_stream.py applies to live cameras:
  * a `head` box (bare head) is a NO_HELMET violation;
  * services/ppe_rules.find_missing_vests: every head/helmet is a person, a
    torso is estimated below it, and no overlapping `vest` box = NO_VEST.

Outputs (in --out):
  annotated/<image>      boxes + verdict drawn on each image
  ppe_results.csv        image, category, detections, classes, confidences,
                         violations, verdict, expected, correct
  ppe_summary.json       verdict accuracy per category (when images are in
                         category folders), class counts, and - with --labels -
                         per-class precision/recall at several thresholds

Real-world photos go in data/verify/ppe/<category>/ (see data/verify/README.md);
the folder name is the expected verdict:
  helmet_vest -> OK            no_helmet -> NO_HELMET      no_vest -> NO_VEST
  neither -> NO_HELMET+NO_VEST helmet_in_hand -> NO_HELMET
  multiple_people / far_away / low_light -> reported, no single expected verdict

Model metrics on a labelled split (precision, recall, mAP@50 per class) come
from Ultralytics itself:  --val data/dataset_test_eval.yaml

Run from ai-service/ with the venv:
  python scripts/verify_ppe.py --images data/verify/ppe
  python scripts/verify_ppe.py --images data/test_images --conf 0.5
  python scripts/verify_ppe.py --val data/dataset_test_eval.yaml
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

import cv2

SERVICE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVICE_ROOT))

from services.ppe_rules import find_missing_vests, iou  # noqa: E402

EXPECTED = {
    "helmet_vest": {"OK"},
    "no_helmet": {"NO_HELMET"},
    "no_vest": {"NO_VEST"},
    "neither": {"NO_HELMET", "NO_VEST"},
    "helmet_in_hand": {"NO_HELMET"},
}
IMAGE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".bmp"}
COLORS = {"helmet": (80, 175, 76), "vest": (80, 175, 76), "head": (54, 67, 244), "no_vest": (54, 67, 244)}


def predict(model, image_path: Path, conf: float):
    """[(label, confidence, [x1,y1,x2,y2])] - same call shape as the live service (8.0.0 needs a path)."""
    result = model.predict(source=str(image_path), conf=conf, verbose=False)[0]
    names = getattr(model, "names", None) or model.model.names
    return [(str(names[int(c)]).lower(), float(s), [int(x1), int(y1), int(x2), int(y2)]) for x1, y1, x2, y2, s, c in result.tolist()]


def apply_rules(dets, width: int, height: int):
    heads = [(box, c) for label, c, box in dets if label in ("head", "helmet")]
    vests = [box for label, _, box in dets if label == "vest"]
    violations = []
    if any(label == "head" for label, _, _ in dets):
        violations.append("NO_HELMET")
    missing = find_missing_vests(heads, vests, width, height)
    if missing:
        violations.append("NO_VEST")
    if not heads:
        verdict = "NO_PERSON"
    else:
        verdict = "+".join(violations) if violations else "OK"
    return violations, verdict, missing


def annotate(img, dets, missing, verdict):
    out = img.copy()
    for label, c, (x1, y1, x2, y2) in dets:
        color = COLORS.get(label, (219, 152, 52))
        cv2.rectangle(out, (x1, y1), (x2, y2), color, 2)
        cv2.putText(out, f"{label} {c:.2f}", (x1, max(14, y1 - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, color, 1, cv2.LINE_AA)
    for m in missing:
        x1, y1, x2, y2 = m.torso_box
        cv2.rectangle(out, (x1, y1), (x2, y2), COLORS["no_vest"], 1)
        cv2.putText(out, "no vest", (x1, y2 - 4), cv2.FONT_HERSHEY_SIMPLEX, 0.45, COLORS["no_vest"], 1, cv2.LINE_AA)
    bar = (54, 67, 244) if verdict not in ("OK", "NO_PERSON") else (80, 175, 76)
    cv2.rectangle(out, (0, 0), (out.shape[1], 24), (32, 32, 32), -1)
    cv2.putText(out, f"Verdict: {verdict}", (8, 17), cv2.FONT_HERSHEY_SIMPLEX, 0.55, bar, 1, cv2.LINE_AA)
    return out


def read_labels(label_path: Path, width: int, height: int, names: dict):
    """YOLO txt (class cx cy w h, normalised) -> [(label, box)]."""
    out = []
    if not label_path.exists():
        return out
    for line in label_path.read_text().splitlines():
        parts = line.split()
        if len(parts) < 5:
            continue
        cls, cx, cy, w, h = int(parts[0]), *map(float, parts[1:5])
        out.append((str(names.get(cls, cls)).lower(), [int((cx - w / 2) * width), int((cy - h / 2) * height), int((cx + w / 2) * width), int((cy + h / 2) * height)]))
    return out


def match_counts(preds, truths, iou_thr=0.5):
    """Per-class TP/FP/FN with greedy IoU matching."""
    counts = defaultdict(lambda: Counter())
    for label in {p[0] for p in preds} | {t[0] for t in truths}:
        ps = sorted([p for p in preds if p[0] == label], key=lambda p: -p[1])
        ts = [t[1] for t in truths if t[0] == label]
        used = set()
        for _, _, box in ps:
            best, best_i = None, iou_thr
            for i, tb in enumerate(ts):
                if i not in used and iou(box, tb) >= best_i:
                    best, best_i = i, iou(box, tb)
            if best is None:
                counts[label]["FP"] += 1
            else:
                used.add(best)
                counts[label]["TP"] += 1
        counts[label]["FN"] += len(ts) - len(used)
    return counts


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--images", type=Path, help="folder of images (sub-folders = categories)")
    ap.add_argument("--labels", type=Path, help="optional YOLO labels folder (same file stems) for precision/recall")
    ap.add_argument("--conf", type=float, default=0.5, help="confidence threshold (the service's SAFETY_CONFIDENCE_THRESHOLD)")
    ap.add_argument("--model", type=Path, default=SERVICE_ROOT / "models" / "best.pt")
    ap.add_argument("--out", type=Path, default=SERVICE_ROOT / "data" / "output" / "ppe_verification")
    ap.add_argument("--val", type=Path, help="run Ultralytics val on this dataset yaml (per-class P, R, mAP@50)")
    args = ap.parse_args()

    from ultralytics import YOLO

    model = YOLO(str(args.model))
    names = getattr(model, "names", None) or model.model.names

    if args.val:
        metrics = model.val(data=str(args.val), conf=0.001, iou=0.6, verbose=True)
        print("Ultralytics val finished; per-class P/R/mAP50 are printed above.", getattr(metrics, "results_dict", ""))
        if not args.images:
            return
    if not args.images:
        ap.error("give --images DIR (and/or --val YAML)")

    images = sorted(p for p in args.images.rglob("*") if p.suffix.lower() in IMAGE_EXT)
    if not images:
        sys.exit(f"no images under {args.images}")
    (args.out / "annotated").mkdir(parents=True, exist_ok=True)

    sweep = [0.25, 0.35, 0.5, 0.6, 0.7]
    sweep_counts = {th: defaultdict(Counter) for th in sweep}
    rows, per_category = [], defaultdict(Counter)
    class_counts = Counter()
    for path in images:
        img = cv2.imread(str(path))
        if img is None:
            continue
        h, w = img.shape[:2]
        all_dets = predict(model, path, min(sweep + [args.conf]))
        dets = [d for d in all_dets if d[1] >= args.conf]
        class_counts.update(d[0] for d in dets)
        violations, verdict, missing = apply_rules(dets, w, h)
        rel = path.relative_to(args.images)
        category = rel.parts[0] if len(rel.parts) > 1 else ""
        expected = EXPECTED.get(category)
        correct = None
        if expected is not None:
            got = {"OK"} if verdict == "OK" else set(violations)
            correct = got == expected
            per_category[category]["total"] += 1
            per_category[category]["correct"] += int(correct)
        elif category:
            per_category[category]["total"] += 1
            per_category[category][verdict] += 1
        out_name = "__".join(rel.parts)
        cv2.imwrite(str(args.out / "annotated" / out_name), annotate(img, dets, missing, verdict))
        rows.append([str(rel), category, len(dets), " ".join(d[0] for d in dets), " ".join(f"{d[1]:.2f}" for d in dets),
                     "+".join(violations), verdict, "+".join(sorted(expected)) if expected else "", "" if correct is None else correct])
        if args.labels:
            truths = read_labels(args.labels / (path.stem + ".txt"), w, h, names)
            for th in sweep:
                for label, c in match_counts([d for d in all_dets if d[1] >= th], truths).items():
                    sweep_counts[th][label].update(c)

    with open(args.out / "ppe_results.csv", "w", newline="", encoding="utf-8") as fh:
        wr = csv.writer(fh)
        wr.writerow(["image", "category", "detections", "classes", "confidences", "violations", "verdict", "expected", "correct"])
        wr.writerows(rows)

    summary = {
        "model": str(args.model.name),
        "classes": {int(k): v for k, v in names.items()},
        "confidence_threshold": args.conf,
        "images": len(rows),
        "verdicts": Counter(r[6] for r in rows),
        "detected_class_counts": class_counts,
        "per_category": {k: dict(v) for k, v in per_category.items()},
    }
    scored = [r for r in rows if r[8] != ""]
    if scored:
        summary["verdict_accuracy"] = round(sum(1 for r in scored if r[8]) / len(scored), 4)
    if args.labels:
        def pr(c):
            tp, fp, fn = c["TP"], c["FP"], c["FN"]
            return {"precision": round(tp / (tp + fp), 4) if tp + fp else None, "recall": round(tp / (tp + fn), 4) if tp + fn else None, **c}
        summary["precision_recall_by_threshold"] = {str(th): {label: pr(c) for label, c in counts.items()} for th, counts in sweep_counts.items()}
    (args.out / "ppe_summary.json").write_text(json.dumps(summary, indent=2, default=dict))
    print(json.dumps({k: summary[k] for k in summary if k not in ("precision_recall_by_threshold",)}, indent=2, default=dict))
    print(f"wrote {args.out}/ppe_results.csv, ppe_summary.json and annotated/")


if __name__ == "__main__":
    main()
