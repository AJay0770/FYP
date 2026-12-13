"""Face-recognition verification for BuildSite 360 attendance / violation attribution.

Measures the SAME pipeline the app uses: OpenCV face detection -> ArcFace
embedding -> L2-normalised centroid per enrolled person -> cosine similarity,
accepted at FACE_MATCH_THRESHOLD (0.68 by default).

Data: a folder with one sub-folder per person (e.g. our team's photos in
ai-service/data/verify/faces/<name>/*.jpg), or --lfw to use the public
"Labeled Faces in the Wild" benchmark from scikit-learn's cache.

For each person with enough photos, the first --enroll photos build their
template and the rest are probes. --unknown-people people are never enrolled:
their photos must be REJECTED (they test false matches between different
people). Outputs (in --out):
  face_results.csv     one row per probe: who, best match, score, verdict
  face_summary.json    accuracy, FAR/FRR at the threshold, threshold sweep,
                       edge cases (no face, several faces)

Run from ai-service/ with the venv:
  python scripts/verify_faces.py --lfw --people 20 --unknown-people 10
  python scripts/verify_faces.py --dataset data/verify/faces
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import sys
import tempfile
import time
from pathlib import Path

import cv2
import numpy as np

SERVICE_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SERVICE_ROOT))

MODEL_NAME = "ArcFace"
DETECTOR = "opencv"  # same as endpoints/enrollment.py and safety_stream.py
DEFAULT_THRESHOLD = float(os.getenv("FACE_MATCH_THRESHOLD", "0.68"))


def embed(image_bgr) -> np.ndarray | None:
    """L2-normalised ArcFace embedding of the face in the image, or None."""
    from deepface import DeepFace

    with tempfile.NamedTemporaryFile(suffix=".jpg", delete=False) as handle:
        path = handle.name
    try:
        cv2.imwrite(path, image_bgr)
        vector = DeepFace.represent(img_path=path, model_name=MODEL_NAME, detector_backend=DETECTOR, enforce_detection=True)
    except ValueError:
        return None
    finally:
        os.unlink(path)
    v = np.array(vector, dtype=np.float64)
    return v / np.linalg.norm(v)


def load_folder(root: Path) -> dict[str, list]:
    people = {}
    for person in sorted(p for p in root.iterdir() if p.is_dir()):
        images = []
        for f in sorted(person.iterdir()):
            if f.suffix.lower() in (".jpg", ".jpeg", ".png", ".webp"):
                img = cv2.imread(str(f))
                if img is not None:
                    images.append((f.name, img))
        if images:
            people[person.name] = images
    return people


def load_lfw(min_faces: int) -> dict[str, list]:
    from sklearn.datasets import fetch_lfw_people

    data = fetch_lfw_people(min_faces_per_person=min_faces, resize=1.0, color=True, funneled=True,
                            slice_=None, download_if_missing=False)
    people: dict[str, list] = {}
    # scikit-learn returns floats in 0..1 (older versions 0..255); scale to 8-bit.
    scale = 255.0 if float(data.images.max()) <= 1.0 else 1.0
    for i, (img, target) in enumerate(zip(data.images * scale, data.target)):
        name = data.target_names[target].replace(" ", "_")
        bgr = cv2.cvtColor(np.clip(img, 0, 255).astype(np.uint8), cv2.COLOR_RGB2BGR)
        people.setdefault(name, []).append((f"{name}_{i}.jpg", bgr))
    return people


def rates(genuine: list[float], impostor: list[float], threshold: float) -> dict:
    frr = sum(1 for s in genuine if s < threshold) / len(genuine) if genuine else None
    far = sum(1 for s in impostor if s >= threshold) / len(impostor) if impostor else None
    return {"threshold": round(threshold, 3), "FRR": None if frr is None else round(frr, 4), "FAR": None if far is None else round(far, 4)}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dataset", type=Path, help="folder with one sub-folder of photos per person")
    ap.add_argument("--lfw", action="store_true", help="use LFW from the scikit-learn cache instead")
    ap.add_argument("--people", type=int, default=20, help="how many people to enrol (default 20)")
    ap.add_argument("--unknown-people", type=int, default=10, help="people never enrolled, used as impostors")
    ap.add_argument("--enroll", type=int, default=5, help="photos per person used for enrolment")
    ap.add_argument("--probes", type=int, default=5, help="max probe photos per person")
    ap.add_argument("--threshold", type=float, default=DEFAULT_THRESHOLD)
    ap.add_argument("--out", type=Path, default=SERVICE_ROOT / "data" / "output" / "face_verification")
    args = ap.parse_args()

    if args.lfw:
        people = load_lfw(min_faces=args.enroll + 2)
        source = "LFW (scikit-learn cache)"
    elif args.dataset:
        people = load_folder(args.dataset)
        source = str(args.dataset)
    else:
        ap.error("give --dataset DIR or --lfw")

    eligible = [n for n, imgs in people.items() if len(imgs) > args.enroll]
    enrolled_names = eligible[: args.people]
    unknown_names = [n for n in people if n not in enrolled_names][: args.unknown_people]
    print(f"{source}: {len(people)} people, enrolling {len(enrolled_names)}, {len(unknown_names)} never enrolled")
    args.out.mkdir(parents=True, exist_ok=True)

    t0 = time.time()
    templates, names = [], []
    enrol_failures = 0
    for name in enrolled_names:
        vectors = [v for v in (embed(img) for _, img in people[name][: args.enroll]) if v is not None]
        enrol_failures += args.enroll - len(vectors)
        if not vectors:
            continue
        c = np.vstack(vectors).mean(axis=0)
        templates.append(c / np.linalg.norm(c))
        names.append(name)
    matrix = np.vstack(templates)

    rows, genuine, impostor, no_face = [], [], [], 0
    correct_id = 0
    probe_sets = [(n, people[n][args.enroll: args.enroll + args.probes], True) for n in names]
    probe_sets += [(n, people[n][: args.probes], False) for n in unknown_names]
    for name, images, is_enrolled in probe_sets:
        for fname, img in images:
            v = embed(img)
            if v is None:
                no_face += 1
                rows.append([name, fname, is_enrolled, "", "", "NO_FACE"])
                continue
            sims = matrix @ v
            best = int(np.argmax(sims))
            score = float(sims[best])
            if is_enrolled:
                own = float(sims[names.index(name)])
                genuine.append(own)
                # The strongest wrong identity is what would cause a false match.
                impostor.append(float(np.max(np.delete(sims, names.index(name)))))
                ok_id = names[best] == name and score >= args.threshold
                correct_id += ok_id
                verdict = "CORRECT" if ok_id else ("WRONG_PERSON" if score >= args.threshold else "REJECTED")
            else:
                impostor.append(score)
                verdict = "FALSE_MATCH" if score >= args.threshold else "CORRECTLY_REJECTED"
            rows.append([name, fname, is_enrolled, names[best], round(score, 4), verdict])

    with open(args.out / "face_results.csv", "w", newline="", encoding="utf-8") as fh:
        w = csv.writer(fh)
        w.writerow(["person", "image", "enrolled", "best_match", "similarity", "verdict"])
        w.writerows(rows)

    enrolled_probes = sum(1 for r in rows if r[2] and r[5] != "NO_FACE")
    unknown_probes = sum(1 for r in rows if not r[2] and r[5] != "NO_FACE")
    summary = {
        "source": source,
        "model": MODEL_NAME,
        "detector": DETECTOR,
        "threshold": args.threshold,
        "enrolled_people": len(names),
        "unknown_people": len(unknown_names),
        "enrolment_photos_without_face": enrol_failures,
        "probes_enrolled": enrolled_probes,
        "probes_unknown": unknown_probes,
        "probes_no_face": no_face,
        "identification_accuracy": round(correct_id / enrolled_probes, 4) if enrolled_probes else None,
        "wrong_person_matches": sum(1 for r in rows if r[5] == "WRONG_PERSON"),
        "unknown_false_matches": sum(1 for r in rows if r[5] == "FALSE_MATCH"),
        "at_threshold": rates(genuine, impostor, args.threshold),
        "genuine_similarity": {"mean": round(float(np.mean(genuine)), 4), "p5": round(float(np.percentile(genuine, 5)), 4)} if genuine else None,
        "impostor_similarity": {"mean": round(float(np.mean(impostor)), 4), "p95": round(float(np.percentile(impostor, 95)), 4), "max": round(float(np.max(impostor)), 4)} if impostor else None,
        "sweep": [rates(genuine, impostor, th) for th in np.arange(0.30, 0.86, 0.05)],
        "seconds": round(time.time() - t0, 1),
    }

    # Edge cases the app must refuse at enrolment.
    try:
        from endpoints.enrollment import _count_faces

        blank = np.full((480, 640, 3), 128, np.uint8)
        dark = (people[names[0]][0][1] * 0.15).astype(np.uint8)
        group = np.hstack([people[n][0][1] for n in names[:3]])
        cases = {"blank image": blank, "very dark photo": dark, "three faces side by side": group}
        summary["edge_cases"] = {}
        for label, img in cases.items():
            ok, buf = cv2.imencode(".jpg", img)
            summary["edge_cases"][label] = {
                "faces_counted": _count_faces(buf.tobytes()),
                "embedding": "none (rejected)" if embed(img) is None else "produced",
            }
    except Exception as exc:  # pragma: no cover - diagnostic only
        summary["edge_cases_error"] = str(exc)

    (args.out / "face_summary.json").write_text(json.dumps(summary, indent=2))
    print(json.dumps({k: summary[k] for k in ("identification_accuracy", "at_threshold", "wrong_person_matches", "unknown_false_matches", "genuine_similarity", "impostor_similarity")}, indent=2))
    print(f"wrote {args.out / 'face_results.csv'} and face_summary.json")


if __name__ == "__main__":
    main()
