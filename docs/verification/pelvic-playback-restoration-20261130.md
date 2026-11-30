# Single-viewer playback restoration — 2026-11-30

The original viewer at <http://127.0.0.1:3027/> again plays the last complete 962-pose, 7.3-second demonstration. The separate 3028 staging listener is closed. This repairs the playback regression; the user's rejected model appearance and tissue motion remain unresolved.

The regression occurred when the published animation was replaced with a one-pose candidate. The viewer correctly disabled playback for one pose, leaving the user without the previously working interaction. Internal candidate validation had also been presented as a separate user-facing thing. The delivery contract is now one feature at the original address, retaining working playback until a complete replacement passes.

## Restored data and provenance

- Source run: `models/pelvic-rebuild/output/closed-wall-entry03-recovery-60mm`.
- Frozen restoration workspace: `.backup-20261130/single-viewer-playback-20261130-113346`.
- Previous published assets retained under that workspace's `previous-published/`.
- All archived input hashes were checked. Complete-cycle validation passed afresh against the matching frozen inputs. Every exported segment passed the existing file/WebGL float32 CCD check. Export: 962 frames, 128,179 display vertices, 1,479,698,376 bytes streamed through the existing player.
- A matching static Blender file and four renders were regenerated and restored with the playback assets.
- Metadata explicitly sets `delivery.kind = playback-baseline` and `modelAndMotionAccepted = false`. The page visibly says “旧版播放已恢复 · 效果待修正”. This dataset does not claim the requested model repair is complete.

## Actual playback verification

`py -3.12 models/pelvic-rebuild/check_viewer.py` completed with exit code 0 on the original 3027 viewer. Desktop 1440×1000 and mobile 390×844 both played to the final frame, observed 静止/加载/保持/退出/恢复, and passed pause, step, scrub, speed and reset checks. Neither viewport autoplayed or produced a page error. Evidence: `models/pelvic-rebuild/output/viewer-check.json` and the corresponding `viewer-*-checked.png`/phase captures. The desktop screenshot was inspected after the run.

`prepare_view.py` now refuses a static export over an existing multi-frame published dataset. Its regression test verifies that both metadata and binary remain unchanged. All six `DiskTrajectoryChecks` pass; targeted Ruff and viewer Oxlint checks pass.

The separate internal `rounded-entry05-consistent` cycle exited abnormally with code 3221226505 before producing its final report; it has not been published or accepted. Its prefix and frozen inputs remain diagnostic evidence. Further model/motion repairs must continue within the same feature and preserve the restored user-facing playback.
