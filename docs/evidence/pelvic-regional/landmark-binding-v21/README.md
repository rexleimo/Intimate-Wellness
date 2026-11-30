# Solid-bound anatomical references

Application solver behavior remains `joint-dual-v14`, with the retained-force time-step fix from `force-clock-v19`. This change evaluates os/fundus and cervical reference points using the solid's tetrahedral affine binding; forniceal markers follow the shared crown vertices. It adds no mechanical nodes, tissue targets, accepted travel or organ displacement. Optional frame arrays are included in worker transfer and cache memory accounting.

The 36-file `reviewed-files.json` freezes current source. Regional checks pass 16/16 and primitive checks pass 15/15. Typecheck, build and lint also pass; the pre-existing `aspect` lint warning and build chunk-size warning remain. The suite contains 69 checks. These grouped checks are not a complete suite or catalogue run.

`nswt-landmark-preview-check.json` compares current read-only frame packing with the previous force-corrected packing at the rejected stationary v16 peak. Pose, field, contact surfaces, abdomen, loads and all mechanical state are equal. The corrected external/internal os and fundus references differ from the old nearest-vertex method by 0.790/1.145/3.429 mm respectively. Rigid rotation and atlas rest-position regressions are permanent tests.

`viewport-reference-check.json` checks all seven marker mesh positions and all 35 cervical line vertices exactly in the actual viewport, in desktop English and 390-pixel mobile Chinese. All 90 observed geometries, materials and textures dispose; renderer memory and attached canvas count return to zero. This is an isolated background browser smoke test using a saved rejected state. The original `#uterus-study` page and its solver were not replaced by the diagnostic route.

Both images under `diagnostic-images/` were actually read, and the user supplied them again. Upper-wall prism/corner artifacts and abnormal organ configuration remain visibly unacceptable. Correct marker attachment is not medical shape acceptance, successful loading/withdrawal or a full browser-cycle result.

Overall status remains **REJECTED / complete: false**. No commit, push, deployment or version bump was performed.
