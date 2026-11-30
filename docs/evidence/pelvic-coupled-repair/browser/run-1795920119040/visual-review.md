# Clear M — concave-profile source browser review

Scope: `clear-M-300-1795920050802.json`. This candidate passes its numerical, independent geometry and actual browser image gates. The overall repair remains **NOT ACCEPTED** while original M and the full loaded pelvic catalogue are pending.

## Evidence actually reviewed

- `captures.json`: chapter/view metadata, bilingual mobile states and the two playback-trace summaries.
- `clear-M-review-phases.png`: advancing, start, peak, hold, withdrawal and rebound.
- `clear-M-review-views.png`: cutaway, full prop and abdominal display scales 1×/5×.
- `clear-M-review-mobile.png`: English and Chinese at a 390 × 844 viewport.
- `clear-M-review-playback.png`: all eleven sequential screenshots captured during continuous playback.
- `clear-M-mobile-page-en.png` and `clear-M-mobile-page-zh-CN.png`: actual mobile page layout, visible header, camera controls and viewport.
- `clear-M-peak-cutaway-en.png` and `clear-M-default-speed-final-en.png`: individual full-resolution images.

## Checks and observations

| Gate | Evidence | Result |
| --- | --- | --- |
| From-rest numerical cycle | `clear-M-300-1795920050802.json` | PASS: 301 frames, 765.206 s offline computation, physical clock 301/48 s, complete withdrawal, no solver frame |
| Independent displayed geometry | `clear-M-300-1795920050802-geometry.json` | PASS: all 301 frames, matching source hashes, displayed prop penetration 0, minimum bone gap −1.974423836323414e-8 m, final wall displacement 0.0170605 mm |
| Installed trajectory identity | `capture-pelvic-browser.py` checks against the candidate bytes and source hashes | PASS |
| Browser errors and mobile overflow | `captures.json` and capture assertions | PASS: no page errors or detected document horizontal overflow in either language |
| Continuous playback at 0.5× | 94 strictly increasing observed frame indices | PASS: 0 through 300 in 12.6047 s |
| Continuous playback at 1× | 46 strictly increasing observed frame indices | PASS: 0 through 300 in 6.3352 s |
| Actual image review | Images listed above | PASS for this candidate |

The entrance widens around the original prop during advancement, retains the loaded shape during holding, narrows during withdrawal and returns to its resting appearance after complete release. The full-prop view includes both tip and base. The loaded region stays below the cervical collar. The peak is labeled “At modeled bone clearance limit” / “达到模型骨性间隙限制”; its approximately 32.1 mm advance must not be described as reaching the fornix. The displayed peak reaction is approximately 2.21 N.

Abdominal 1× and 5× legends explicitly identify the display scale. The small response in these images is consistent with this lower-channel loading case; the images do not imply a large abdominal displacement. Both mobile languages retain readable phase/depth labels and the anatomical viewport.

The sequential images show advance, the loaded interval, withdrawal and final release. Screenshot pixels and DOM readback are asynchronous while playing; sheet labels are nearby readback observations, not exact pixel timestamps. Static chapter captures are paused. The retained WebM and playback traces establish browser completion and observed stage behavior; they do not constitute a hardware performance benchmark.

## Verdict

**APPROVED for this clear M candidate's numerical, geometry and browser-image gates.** Original M and the remaining loaded catalogue have no verdict yet. Core regressions 30/30, focused regressions 40/40 and shared regressions 92/92 pass on this source; typecheck, lint and build pass with their existing warnings.

All forces and displacements remain uncalibrated model outputs, not human measurements.
