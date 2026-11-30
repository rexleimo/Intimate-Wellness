# Whole-wall fold reserve and solved abdominal displacement

Status: **candidate; complete-cycle and browser acceptance pending**. Overall pelvic effect remains **REJECTED / complete: false**.

This candidate replaces the local-only vaginal material reference with an area-equivalent whole-wall lower bound, retains the original 1.2 wall strain bound, and adds exact spatial query rejection plus solved abdominal displacement colors. These are uncalibrated atlas-derived mechanisms, not measured arousal capacity or human loading response.

Current checks:

- `npm run check`: PASS.
- `npm run lint`: PASS with the pre-existing unused `aspect` warning at `app/scene.tsx:99`.
- `npm run build`: PASS with the pre-existing large-chunk warning.
- Primitive group: 15/15 PASS (`test-primitive.txt`).
- Regional group: 18/18 PASS (`test-regional.txt`).
- `query-benchmark.json`: exact equality in the recorded local comparison; timing is not a complete-cycle measurement.

`nswt-v22-diagnostic.mjs` records controlled prescribed advance, accepted contact residual, material strain, vault load, abdominal response and independent displayed wall/cervical/uterine gaps. Complete loading/holding/withdrawal/recovery and actual browser images remain required. No source dimension, contact tolerance, rod-length tolerance, material bound or drive target is changed by this candidate.
