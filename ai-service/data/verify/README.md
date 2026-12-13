# Real-world verification photos

Photos here are **not committed** (see `.gitignore`): faces are biometric data.
Results produced from them go into `docs/ai/AI_VERIFICATION.md`.

## PPE (`ppe/<category>/`) - run `python scripts/verify_ppe.py --images data/verify/ppe`

The folder name is the expected verdict, so the script scores itself.

| Folder | What to photograph (5-10 each, phone camera is fine) | Expected verdict |
|---|---|---|
| `helmet_vest/` | One person wearing a hard hat **and** a hi-vis vest, standing 2-6 m away | `OK` |
| `no_helmet/` | Vest on, no hard hat (bare head or cap) | `NO_HELMET` |
| `no_vest/` | Hard hat on, ordinary shirt, no vest | `NO_VEST` |
| `neither/` | No hard hat, no vest | `NO_HELMET + NO_VEST` |
| `multiple_people/` | 3-6 people, mixed PPE (write who wears what in the file name, e.g. `3ok_2nohelmet.jpg`) | reported, checked by hand |
| `far_away/` | One or two people 10-20 m from the camera | reported (expect misses: heads under ~18 px are skipped) |
| `low_light/` | Dusk / indoor without lights, mixed PPE | reported |
| `helmet_in_hand/` | Person **holding** a hard hat (not wearing it) | `NO_HELMET` |

Tips: shoot at roughly the height and angle of a site camera (2-3 m up, looking
down slightly); include the whole torso so the vest check can run.

## Faces (`faces/<person_name>/`) - run `python scripts/verify_faces.py --dataset data/verify/faces`

One sub-folder per team member, **10-15 photos each**, single face per photo:
- 5 "enrolment-style": facing the camera, good light, no sunglasses;
- 5-10 "site-style": a hard hat on, slight angle, from 2-3 m, one or two in poor light.

The script enrols each person from their first 5 photos and tests the rest, and
also checks false matches **between** team members. Add a folder for someone
who will NOT be enrolled (a friend) with `--unknown-people 1` to test strangers.
