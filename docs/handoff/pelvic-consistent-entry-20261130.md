# Consistent rounded entrance — 2026-11-30

**User correction supersedes the staging delivery described below:** one feature, original viewer at 3027. The user objected to receiving two things while the original stopped playing. Port 3028 has been closed. Restore/retain a clearly labeled last-working playback baseline at 3027 while completing the model/motion repair internally. Do not replace working playback with a static candidate; `prepare_view.py` now guards this regression. Restoration is being verified under shell `sh_22a840a45001NoXPV1aS8IWV2J`; do not claim it restored until export and actual browser playback succeed. Preserve independent runs and source work; no extra user-facing product or version-selection flow is requested.

Overall model/animation remains **NOT ACCEPTED**. This record belongs to the `rounded-entry05-consistent` experiment. Other sessions have also authored a separate `rounded-entry05-classified` experiment; preserve their source and outputs, and do not stop their jobs or conflate their evidence.

## Changes and evidence

The revision-04 durable trial was stopped after confirming `anatomy.py` source drift during execution. Its 193 committed poses through 0.624609375 s/native frame 192 survive with an explicit `interruption.json`; they are diagnostic only. A saved 30.141 mm handle sample has 29.326 mm tip travel, 0.555 mm entrance axial shift and entry area 121.418 mm² versus rest 109.802 mm². It does not establish full-travel improvement.

The first entrance-fillet candidate had minimum reproductive mean ratio 0.016685. The consistent candidate rounds the inner mucosal opening of wall and surrounding material tools before union/fragmentation, instead of cutting the rounded union with sharp tools. The outer wall rim is excluded from the fillet selector. The radius is an uncalibrated 1 mm geometry assumption; original prop surface/scale is retained.

Candidate `models/pelvic-rebuild/output/rounded-entry05-consistent/static-check.json` records closed boundaries, positive volumes, no rest intersections, and minimum mean ratios 0.153887 reproductive, 0.298121 bladder and 0.338776 rectum. The worst reproductive cell is in the uterus. The first undeformed approach contact is reproductive tissue at 25.216 mm external handle travel; bladder/rectum remain separate over the tested 60 mm approach.

Verification:

- Main workspace: 38 tests pass across `test_rebuild`, `test_resume_state`, `test_native_resume`, `test_native_recovery` and `test_interrupted_evidence`.
- Candidate runtime: all nine `test_rebuild.AnatomyChecks` pass against its own geometry and original catalogue.
- Candidate CUDA rest trial: 0.02 s completes with no input drift or native warnings/errors.
- Candidate staged browser: desktop and mobile static checks pass, no page errors. These are not dynamic playback evidence.
- Candidate Blender: `runtime/output/pelvic-rebuild.blend` and four new static renders generated successfully. These are not baked animation evidence.
- Ruff passes on changed Python code; Oxlint passes on `serve.mjs`.

`run_snapshot.py` lets `audit_entry_motion.py --committed-prefix` and `inspect_motion.py --committed-prefix` read a fixed committed prefix without creating a final acceptance report. The added test checks this boundary. The actual revision-04 snapshots were inspected in rest/loading views.

Staged validation now accepts `PELVIC_DATA_ROOT` and `PELVIC_VIEWER_PORT` in `serve.mjs`, and `PELVIC_VIEWER_URL`/`PELVIC_CHECK_ROOT` in `check_viewer.py`. Defaults retain port 3027 and normal output paths. This lets a completed candidate be tested without replacing published files.

## Active work

Cycle label: `rounded-entry05-consistent-cycle-60mm`.

Shell: `sh_22a6b7465001p3fNXAPo3NhQnH`.

Frozen runtime: `models/pelvic-rebuild/output/rounded-entry05-consistent/runtime/`.

Operational launcher: `C:/Users/Administrator/AppData/Local/Temp/opencode/pelvic-run-consistent.py`.

Requested cycle: 7.3 s, 60 mm external handle travel, mesh-aware 100 µm maximum contact activation, native adaptive resistance/CFL, unchanged independent 10 nm separation and 0.1 nm CCD tolerance. It resumes its matching accepted 0.02 s rest checkpoint. Wait for completion notification; do not poll or duplicate.

Staging service: `http://127.0.0.1:3028/`, shell `sh_22a6cf5db0012GA4WmueqZYHW1`, serving the runtime's static export. Port 3027 remains the existing static preview. No candidate animation has been promoted.

On completion:

1. Read the runtime's `output/rounded-entry05-consistent-cycle-60mm/report.json`. Preserve failures; do not publish them.
2. Run motion audit and multi-angle captures from frozen inputs, comparing at matched handle travel. The launcher creates a common-output junction after exit.
3. Run `verify_cycle.py` and `prepare_view.py --run rounded-entry05-consistent-cycle-60mm` from the frozen runtime so all provenance checks use its matching source/geometry.
4. Run actual desktop/mobile staged playback checks at 3028, including all five phases, pause, step, scrub and reset. Inspect screenshots.
5. Promote only after those gates pass. Preserve earlier datasets before replacing published files. If motion fails, diagnose its actual rejected primitives and continue repair.
