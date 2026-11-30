VERDICT: LIMITED PASS — transparent M numerical cycle only

Overall pelvic effect: REJECTED / complete: false.

Candidate: contact-guard-v23.

Implemented:
- Per-iteration conservative wall candidate detection.
- Projected-only finite wall query excludes invalid internal endpoint overhang.
- Thickness-bounded inner broadphase center.
- Shared profile-knot segment radii for wall and embedded contact.
- Positive-multiplier release preserved.
- Focused conservative-radius and broadphase regressions.
- Independent review: no remaining concrete findings after projected-query and two-phase broadphase corrections.
- Rejected two-iteration refresh variant: slower early contact prefix; not retained.

Checks:
- PASS: npm run check.
- PASS: npm run lint (pre-existing aspect warning).
- PASS: npm run build (pre-existing large-chunk warning).
- PASS: 18/18 primitive checks.
- PASS: 19/19 regional checks.
- PASS: 89/89 shared bowel/organ/streaming/native regressions (`shared-regression.txt`).
- PASS: strict transparent M complete cycle, 301/301 frames in 656.27 s; no numerical failure, full withdrawal/rebound, accepted contact/material, rigid geometry and sampled displayed-surface separation (`cycle-clear-M.json`).
- FAIL: saved-peak bone check — 43 vaginal samples inside pubis, maximum depth 0.63627 mm; sacrum/cervix/uterus clear (`clear-peak-bone-overlap.json`).
- FAIL: saved-peak actual viewport/organ shape is not accepted; six images were read (`diagnostic-images/`).
- FAIL: browser clear M preparation stops at the existing 2 s/frame and 15 s total Worker budget; no browser or visual pass.
- REJECTED diagnostic: wall/bone projection regressed to `limit: "solver"` at frame 87; not installed. See [ADR 0012](../../adr/0012-pelvic-wall-bone-contact.md).
- INCOMPLETE: original M prefix reached frame 121 without a limit; stopped for runtime. Full original M cycle, full catalogue, shared bowel regression, bone separation and visual acceptance remain pending.

No dimensions, contact tolerance, rod-length tolerance, material bounds or drive targets changed.
