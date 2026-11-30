# Per-iteration pelvic wall candidate detection

Status: **numerical candidate only; actual viewport and bone checks FAIL**. Overall pelvic effect remains **REJECTED / complete: false**.

The previous solver rebuilt wall contact candidates every eight ordinary iterations. New penetrations could remain outside that stale set while elastic, material, plane and rod-length corrections continued every iteration. This candidate detects wall candidates every iteration with a conservative capsule broadphase. Exact director evaluation and projected finite-segment queries run only for nearby samples or samples with a positive multiplier that may need release. Wall segments with axial projection outside the finite segment are excluded, so internal bend endpoints cannot create false radial hits that the capsule broadphase would correctly reject.

The broadphase center is the weighted inner-sheet point. Displayed outer thickness is bounded by the absolute weight sum times the largest participating wall thickness; that bound is added to the existing 2 mm candidate halo. Inner and outer copies share one conservative broadphase result using the maximum wall thickness bound. All unique candidates are detected before any contact correction moves nodes, then the solve phase reuses that pre-sweep set. Segment radii include both endpoints and every profile ring, using the same helper for wall and embedded contact. Embedded exhaustive refresh remains every eight iterations.

Current checks:

- `npm run check`: PASS (`check.txt`).
- `npm run lint`: PASS with the pre-existing unused `aspect` warning at `app/scene.tsx:99` (`lint.txt`).
- `npm run build`: PASS with the pre-existing large-chunk warning (`build.txt`).
- Primitive group: 18/18 PASS (`test-primitive.txt`).
- Regional group: 19/19 PASS (`test-regional.txt`).
- Shared bowel/organ/streaming/native regression: 89/89 PASS (`shared-regression.txt`).
- Changed-source hashes: `reviewed-files.json`.
- Preliminary transparent M prefix (`clear-prefix-52mm.log`, before shared inner/outer broadphase): reaches 52.0 mm with no limit in 270.55 s; the process was stopped after that diagnostic point. This is not a complete cycle or a browser preparation measurement, and its timing is superseded by the current candidate.
- Rejected two-iteration variant (`two-iteration-prefix.log`): frame 71 took 29.66 s versus 16.89 s for per-iteration detection; stopped without a complete cycle. Reduced broadphase frequency increased contact iterations and was not retained.
- Per-iteration prefix (`per-iteration-prefix.log`): stopped after frame 121 at 218.92 s without reaching frame 131 within the diagnostic window. Not a complete benchmark; superseded by the completed cycle below.
- Transparent M complete cycle: **PASS** in 656.27 s (`cycle-clear-M.json`, `cycle-clear-M.log`). All 301 frames completed with no numerical failure or first-contact boundary latch; maximum model advance 88.6153 mm, full withdrawal, wall/abdominal rebound, original rigid length/orientation and sampled displayed wall/cervix/uterus separation passed. These are uncalibrated model results, not human capacity or visual acceptance.
- Original M prefix (`original-M-prefix.log`): reached frame 121 at 308.97 s with no limit, but was stopped before completing the cycle because the flexible path remained too slow for the current validation window. Original M acceptance is still pending.
- Browser clear M: **FAIL — existing computation budget**. The interactive Worker stops at `step-timeout`/`run-timeout` (2 s per frame, 15 s total) before the 656 s numerical cycle can complete (`browser-clear-budget-failure.log`). This is a preparation-policy failure, not a contact nonconvergence result; no browser pass or actual visual acceptance is claimed.
- Saved-peak actual viewport: six images were rendered and read (`diagnostic-images/`, `clear-peak-viewport.json`). Resource disposal passes, but the upper-wall/organ configuration is still not accepted as credible.
- Saved-peak bone check: **FAIL**. Pubis contains 43 vaginal samples (14 vertices, 14 edge midpoints, 15 face centers), maximum sampled depth 0.63627 mm. Sacrum, cervix and uterus have zero detected penetrations (`clear-peak-bone-overlap.json`).
- Saved-peak shape metrics: cervix/uterus centroids shift 23.55/13.47 mm while bladder/rectum shift 0.96/0.68 mm; upper fornix rows deform asymmetrically (`clear-peak-shape-metrics.json`). These are model diagnostics, not human measurements.
- Bone-aware candidate: **REJECTED / not installed**. A from-rest prefix reached frame 87 with `limit: "solver"` (`bone-contact-prefix-failure.log`). Production was reverted to the previously passing numerical solver; `app/pelvic-bone-query.ts` and `app/pelvic-bone-contact.ts` remain diagnostic modules only.

`nswt-contact-cycle.mjs` is the strict complete-cycle runner. It rejects any numerical-failure frame, checks accepted contact/material bounds, original rigid geometry, displayed wall/cervical/uterine separation, complete withdrawal and wall/abdominal rebound. The transparent M numerical cycle passes; no browser or effect pass is claimed.

No source dimension, contact tolerance, rod-length tolerance, material bound or drive target is changed. Bone collision, calibrated physiology, credible upper-wall shape and actual visual acceptance remain unresolved.
