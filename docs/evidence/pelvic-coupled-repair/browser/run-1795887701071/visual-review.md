# Clear M — current-source browser review

Scope: clear M candidate `clear-M-300-1795887649628.json` only. The overall repair remains **NOT ACCEPTED** until original M and the complete loaded catalogue pass their remaining gates.

VERDICT:

FILES_REVIEWED:
- `captures.json`: lines 1–265 and both playback-trace summaries (generated evidence).
- `clear-M-review-phases.png`: actually read; advancing, rest, peak, hold, withdrawal and rebound.
- `clear-M-review-views.png`: actually read; cutaway, complete prop and abdominal display scales 1×/5×.
- `clear-M-review-mobile.png`: actually read; English and Chinese at a 390 × 844 browser viewport.
- `clear-M-review-playback.png`: actually read; sequential screenshots taken during continuous playback through the final solved frame.
- `clear-M-mobile-page-en.png`, `clear-M-mobile-page-zh-CN.png`: actually read; visible mobile page/header, controls and viewport layout.
- `clear-M-default-speed-final-en.png`, `clear-M-peak-cutaway-en.png`: actually read at individual image resolution.
- `app/pelvic-cap-section.ts`: lines 1–43 (new); exact finite cervical-section derivatives.
- `app/pelvic-contact-solver.ts`: lines 213–258 (changed); complete contact gradients and reactions.

CHECKS:
- `node --experimental-transform-types scripts/verify-pelvic-coupled.mjs clear M 300 --step-ms=300000`: PASS; 301 accepted numerical frames, 680.301 s offline, physical clock 301/48 s, complete withdrawal.
- `node --experimental-transform-types scripts/verify-pelvic-candidate.mjs docs/evidence/pelvic-coupled-repair/clear-M-300-1795887649628.json --install`: PASS; 301 independent Float32 geometry checks, source identity matches, prop penetration 0, minimum bone gap −1.974423836323414e-8 m, final wall displacement 0.0170605 mm.
- `python scripts/capture-pelvic-browser.py docs/evidence/pelvic-coupled-repair/clear-M-300-1795887649628.json`: PASS; no page errors, no detected document horizontal overflow in either mobile language.
- 0.5× continuous playback: PASS; 93 strictly increasing observed frame indices, 0 through 300, 12.6091 s.
- 1× continuous playback: PASS; 46 strictly increasing observed frame indices, 0 through 300, 6.3989 s.
- Actual image review: PASS for this candidate; the entrance expands around the prop on advance, retains a loaded shape during hold, and returns to the narrow resting shape after withdrawal. The prop remains fully visible in the full-prop view. Bone-limited advance is correctly identified in both languages. The collar/uterus remain above this lower-channel contact region. Abdominal 1×/5× labels are explicit; no large displacement is implied by the pictures.
- `npm run test:pelvic-coupled`: PASS, 27/27.
- `node aios/temp/pelvic-coupled-repair/regressions.mjs`: PASS, 40/40.
- Shared Worker/organ/playback/timeline/native suite: PASS, 65/65.
- `npm run check`: PASS.
- `npm run lint`: PASS; existing unused `aspect` warning.
- `npm run build`: PASS; existing bundle-size warning.

CODE:
> At modeled bone clearance limit
>
> 达到模型骨性间隙限制

VALIDATION:
APPROVED — score: 1.0, complete: true, missing: []

Retry budget: 3; remaining: 3. This verdict applies to the clear M candidate's numerical, geometry and browser-image gates. It does not approve original M, other loaded catalogue entries or physiological calibration.

The saved WebM is retained with `captures.json`; image review used the actual sequential browser screenshots and the playback traces. Screenshot capture and DOM readback occur asynchronously while playing, so playback-sheet frame labels identify nearby readback observations, not an exact timestamp for the pixels. Static chapter captures are paused. The software-rendered browser recording establishes completion and observed stage behavior; it is not a hardware performance benchmark. All displayed forces and displacements remain uncalibrated model outputs.
