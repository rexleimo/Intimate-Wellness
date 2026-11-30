# Appearance revision 02 — 2026-11-29

The user rejected the first draft's abstract appearance and supplied four anatomical illustrations. This revision reshapes the corpus, cervix/vault transition, bladder outlet and rectum, adds recognizable bilateral adnexa, and provides exterior, anterior-dissection and sagittal views. The four conversation images and the [NCI/SEER anatomical reference](https://training.seer.cancer.gov/cervical-uterine/anatomy/) guide recognition and spatial relationships; they do not supply calibrated patient geometry. The downloaded NCI illustration is `references/nci-female-pelvis.jpg`.

## Geometry and rendering decisions

- CAD remains the owner of the three hollow tissue solids. Shape-preserving section sampling removes the global loft overshoot that made the first attempt fail surface meshing. The final surface spacing is 0.8–2.0 mm, with curvature refinement and Netgen volume optimization.
- The anterior dissection removes anterior boundary triangles along the bent tract's authored midline. Its cut surfaces come from intersections of tissue tetrahedra. The sagittal cut uses the same method at x=0. Lumens remain empty and the fundus remains closed.
- Tubes, fimbriae, ovaries, ligament sheets, mucosal folds and partial bony landmarks are authored reference surfaces. They have explicit roles, occupy separate Blender collections and disappear from trajectory exports. They are not mechanically coupled or part of contact validation. Bony landmarks are partial orientation aids, not a reconstructed complete pelvic ring.
- The viewer uses the actual solid boundary and exact cut intersections. It provides projected anatomical labels, complete-exterior toggle, side section, neighboring-organ toggle, orbit and reset. It contains one static frame. No display deformation or prescribed tissue animation was introduced.
- The old draft and source files were retained in `.backup-20261129/pelvic-appearance-v1`. Earlier solver experiments contain their own frozen inputs. Their acceptance or failures cannot be transferred to this geometry.

## Evidence

Final geometry contains 94,247 vertices, 375,451 tetrahedra and 124,788 boundary triangles across the three solids. Current authoritative files are `output/rest-check.json`, `output/appearance-check.json`, `output/viewer-check.json`, the three `output/pelvic-rebuild*.png` renders and the `output/viewer-*-*.png` browser captures.

| Check | Observed result |
| --- | --- |
| `node models/pelvic-rebuild/run.mjs anatomy.py` | Final subprocess exit 0; source hash matches generated anatomy. Log: `output/appearance-build-final.log`. |
| `node models/pelvic-rebuild/run.mjs mesh_checks.py` | All three boundaries closed; no resting surface intersections; all tetrahedral volumes positive. |
| `node models/pelvic-rebuild/run.mjs -m unittest test_rebuild -v` | 7/7 passed: vaginal lumen/wall, projecting cervix/canal, cavity/closed fundus, collision-boundary mapping, original product geometry, hollow tissue section and export provenance rejection. |
| `node models/pelvic-rebuild/run.mjs prepare_view.py` | One static frame, 62,398 actual boundary vertices; preview anatomy hash matches current geometry. |
| `py -3.12 models/pelvic-rebuild/check_viewer.py` | Desktop 1440×1000 and mobile 390×844 passed exterior/front/side toggles, neighbors, reset, no autoplay, no horizontal overflow, zero page errors. Screenshots saved for all three views. |
| Blender 4.2 background generation | Saved `.blend` and three 1100×1100 PNGs; front and side renders inspected. Front defaults to the dissected view, and side framing includes the bony landmarks. |
| `uvx ruff check models/pelvic-rebuild` | All checks passed. |
| Oxlint on five JS/MJS entries | Exit 0. |
| Python syntax compilation | All 12 source files compiled. |

Gmsh emitted two poor-element warnings before final Netgen optimization. Independent final mean-ratio measurements are 0.1281 (reproductive), 0.2427 (bladder), and 0.3119 (rectum), with no elements below 0.1. These describe mesh shape only and do not establish loaded numerical convergence. The original failed global loft was stopped; no output from that attempt was accepted.

Graph impact/diff queries had no indexed symbols for this new directory, so empty results provide no safety evidence. The workspace has no Git metadata or Python CI/pre-commit hooks. AIOS shell intermittently returned `spawn cmd ENOENT`; local PowerShell supplied execution. No solver cycle was rerun or accepted as part of this appearance revision.

## Scope still open

This is an inspectable anatomical modeling revision, not clinical reconstruction or a validated complete simulation. Material calibration, fascia/pelvic-floor coupling, full pelvic bone geometry, attachment mechanics and accepted loading/withdrawal/recovery remain open. User acceptance of the new visual likeness has not yet been obtained.
