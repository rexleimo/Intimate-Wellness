VERDICT:

FILES_REVIEWED:

- `app/pelvic-apical-body.ts`: lines 46–75, changed — reuse tetrahedral affine coordinates for interior landmarks and the cervical reference.
- `app/pelvic-contact-solver.ts`: lines 441–459, changed — evaluate reference arrays from the accepted state without moving particles.
- `app/contact-types.ts`: lines 21–28, changed — optional reference coordinate arrays and frame contract.
- `app/contact-pelvic-path.ts`: lines 58–78, changed — consume solid-bound reference coordinates in the actual viewport.
- `app/contact-simulation.worker.ts`: lines 12–22, changed — transfer reference buffers.
- `app/use-contact-simulation.ts`: lines 11–18, changed — include reference buffers in bounded cache accounting.
- `tests/pelvic-contact.test.mjs`: lines 245–285, changed — rigid rotation, atlas rest coordinates and detached-buffer transfer assertions.
- `app/pelvic-elastic-system.ts`: lines 23–26, earlier local correction retained — reactions use their originating time step.
- Exact 36-file source hashes are in `reviewed-files.json`. Git metadata are absent; structural targets were not indexed by CRG, so its empty result is not isolation evidence.

CHECKS:

- PASS — `npm run check`.
- PASS — `npm run build`; existing chunk-size warning retained.
- PASS — `npm run lint`; zero errors, existing unused `aspect` warning at `app/scene.tsx:99`.
- PASS 16/16 — `python C:/Users/Administrator/AppData/Local/Temp/opencode/nswt-regional-tests.py regional landmark-binding-v21`; exact log in `test-regional.txt`.
- PASS 15/15 — same launcher with `primitive`; exact log in `test-primitive.txt`.
- PASS 1/1 — same launcher with `force-clock`; exact log in `test-force-clock.txt`.
- PASS — `nswt-landmark-preview-check.mjs`: accepted state unchanged; pose, field, every organ surface, abdomen and loads equal previous force-corrected packing.
- PASS, LIMITED SCOPE — `nswt-landmark-viewport-check.py`: seven markers and 35 cervical points equal frame coordinates in desktop English and mobile Chinese; 90/90 observed resources disposed, renderer geometry/texture memory and attached canvas count zero.
- FAIL — batch and energy stationary withdrawal replays; fresh energy/bone prefix fails at frame 47. See `../diagnostic-projections-v20/README.md`.
- FAIL — saved v16 displayed wall intersects both pubic and sacral bone samples. Vertex-only checks miss the sacral intersection.
- REJECTED — both actual current reference-check images retain unacceptable upper-wall corners/prism and abnormal organ configuration. Images were read and the user supplied them again.
- NOT RUN — full 69-check pelvic suite, current complete catalogue, new complete browser animation or new bowel regression. Grouped checks and saved-state rendering are not substitutes for them.

CODE:

> constraintForce(lambda: number) { return lambda / (this.previousStep * this.previousStep); }

> pelvicLandmarks, cervicalReference: reference.cervicalReference

> if (!state.finite || state.residual > CONTACT_TOLERANCE || state.rodResidual > 0.001 || state.volume <= 0) return 'solver';

VALIDATION:

REJECTED — score: 0.0, complete: false.

Missing:

- Continuous withdrawal with no numerical-failure frame.
- Coupled bone separation for tissue, embedded solids and prop, plus mutual-organ collision treatment.
- Credible upper-wall/organ shape and surrounding-tissue response; model parameters remain uncalibrated against matching three-dimensional human loading data.
- Acceptable preparation performance and complete original M/L, 24-profile, bowel and bilingual desktop/mobile animation evidence.

Next actions:

- Prevent large contact error in ordinary iterations, then solve a consistent contact/material/rod subsystem with an explicit nonlinear acceptance step; retain the contact, rod-length, material and full-clock bounds.
- Start bone-model loading from rest and independently check displayed vertices, edges and face interiors; the already-penetrating v16 peak is diagnostic input only.
- Inspect actual continuous loading/withdrawal pictures and abdominal mesh response at 1×/5×; do not infer medical validity from marker or software checks.
- Only after those mechanisms pass, rerun representative profiles, all 24 specifications, shared bowel behavior, resource disposal and actual browser interaction.

The three v20 investigation families (batch projection, incremental energy and fresh energy/bone prefix) exhaust that diagnostic round's `retry_budget: 3, remaining: 0`. Their failures stay preserved; a future numerical method needs its own source snapshot and evidence. The application solver is unchanged by those candidates. All application changes remain local; version is 0.1.0, with no commit, push or deployment.
