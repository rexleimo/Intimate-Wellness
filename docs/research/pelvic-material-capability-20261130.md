# Material capability investigation — 2026-11-30

Current model and motion remain unaccepted. No candidate in this investigation replaces the original 3027 playback baseline.

## Verified capability results and current work

The official Skyline build and the MKL/Pardiso build both succeed at the pinned commit below. MKL 2026.2.2 fails to compile the upstream code because legacy interfaces were removed; its failed build and log remain under `pardiso-build`. An isolated MKL 2024.2.2 / Intel OpenMP 2024.2.2 SDK builds successfully without editing official source. `pardiso-build-mkl2024/build-report.json` records executable SHA-256 `b60ac32354bcad400ad2acc5092d677b460080cd36daf6ae8f2dbeec1874c4bf`. Actual coupon `backend-process.json` records `linearSolverObserved=pardiso`, rather than inferring solver activation from compilation.

All evidence labels in the following table are under `models/pelvic-rebuild/output/febio-material-capability/`.

| Capability | Evidence | Result and limit |
|---|---|---|
| Ogden m2/m6 stress, energy, volume and free-center load/unload | `ogden-runtime-main02`, `ogden-pardiso-main03` | Both builds pass all 41 states. Synthetic parameters are not fitted pelvic properties. |
| Static contact causality and release | `contact-coupon-run01` | Contact-on moves tissue and passes independent CCD; contact-off stays stationary and its crossing is detected. |
| Finite three-axis supports | `support-coupon-run03`, `support-coupon-main04` | Independent F/k comparison passes, error below 1.4e-16 mm; unloading returns to rest. |
| Mass-proportional support and damping | `support-dynamic-main03` | Newmark average acceleration, dt=1 ms, completes 2 s; maximum analytic-response error 2.55225e-6 mm, final displacement 8.00542e-8 mm. |
| Generalized-alpha support response | `support-dynamic-pardiso-main04`, `support-alpha-fine-main05` | rho-infinity=0.5 at dt=1 ms fails the unchanged 5e-6 mm analytic limit (error 2.62433e-4 mm). dt=10 microseconds passes (3.39547e-6 mm), final displacement 7.74421e-8 mm. This does not validate coarse full-model dynamics. |
| Dynamic contact, exit and settling | `contact-alpha-floor-main04`, `contact-alpha-floor-refined-main05` | rho-infinity=0.5 at dt=50/25 ms completes 7.3 s. Both positive and negative controls pass; contact-on minimum physical gap 0.990472/0.994566 micrometers and minimum J 0.716045/0.716081. Final displacements below 7.1e-13 mm, speeds below 1.7e-10 mm/s. |
| Full frozen tissue import and sparse capacity | `frozen-mesh-scale-main01` | 157102 nodes / 713490 tet4; every coordinate, original cell identity, region, fixed node and finite support verified independently after XML export. Actual small-force Pardiso solve completes in 27.25 s, minJ=0.999999930436, fixed-node shift zero. No prop or contact in this capacity test. |

`first-contact-main01` ended with exit 1 after 82.485 s. Its original prop coordinates, tetrahedra and all complete surfaces pass import audits. The 0.275 s / 4.869375 mm pre-contact equilibrium passes independent checks. The coarse next proposal at 0.55 s produces 4049 negative Jacobians during Newton iteration and is not committed; no contact interval passes. Its solver warning also recommends non-symmetric stiffness for sliding-elastic contact.

`first-contact-adaptive-main02` reached the external 1800 s process deadline. Its complete node records extend to 0.547068739 s, but independent checking rejects the trajectory earlier: the incoming segment from 0.546577778 to 0.546740741 s contains five true zero-gap edge/edge crossings between the original prop tip and the reproductive entrance. The first crossing fraction is 0.4494400; its previous gap is 4.63288 micrometers. Both the incoming segment and endpoint fail, despite positive tetrahedra and small strains. This is a real surface-contact failure in addition to the external timeout. The last independently clear saved state is 0.546577778 s / 25.2103982864 mm handle command. Do not resume the latest 1.17 GB checkpoint as an accepted state; it follows rejected geometry and its loadability is not yet verified. Evidence: `prefix-audit-v2.json`, `first-collision-primitives.json`, `backend-process.json` and retained original `report.json`.

Two diagnostic/configuration corrections were required. The original handle check compared against the cubic intent, whereas FEBio executes the frozen piecewise-linear load curve. The corrected check reads that exact native XML and passes with maximum handle error below 4.0e-8 mm; it preserves the declared path rather than moving stop targets. The original `cutback=0.5` setting was inactive because upstream `FETimeStepController::Retry` uses linear decrement when `aggressiveness=0`. New inputs explicitly set `aggressiveness=1` to activate geometric cutback. The native residual, independent separation and regional strain gates are unchanged.

`first-contact-offset50-main03` also reached its external 1800 s deadline. Its 17 complete saved states through 0.546821209 s / 25.2320653495 mm handle command pass independent swept 10 nm separation, endpoint-intersection, positive-volume, regional-strain, anchor and actual-drive checks. Peak reproductive displacement is only 0.0124295302 mm, minimum reproductive J=0.997617485 and maximum declared strain utilization=0.0132411673. This is a valid shallow-contact prefix beyond the earlier 1 micrometer-offset crossing time, not a completed requested interval or animation acceptance. The timeout occurs while solving the next 0.546902 s step; its uncommitted iterations are not used.

Current bounded continuation is `first-contact-offset50-resume-main04`, shell `sh_22b8caba8001OtXzLHSb51gsow` / PID64340. `resume_febio_entry.py` requires the source independent physical checks, exact original anatomy/prop/XML/binary hashes, and agreement between the final complete output record and latest restart marker. It copies and hashes the six native artifacts into a separate directory before invoking the same binary with `-r state.dmp`. Actual native log confirms `Restarting from time 0.546821`; the original source files remain the protected reference. Checkpoint SHA-256 is `1b48f01ab20148bedea0d29f9785fda41895f61bdb279ac10297d03f2ef12b7f`. The target remains 0.55 s; only the external execution budget changes to 7200 s. Final verification also requires an unchanged saved prefix and unchanged source artifacts. Wait for notification; do not restart the original loading calculation.

This candidate tests a 0.05 mm numerical contact offset in place of 0.001 mm, retaining original mesh coordinates, topology, material choices, support/handle nodes, endpoint and six interfaces. This is an explicit contact-discretization sensitivity, not a selected physical tissue thickness or accepted repair. Native log confirms `aggressiveness=1` and geometric retry steps 0.1375, 0.06875, 0.034375, 0.0171875 s. The flat positive/negative contact coupon with the same 50 micrometer offset passes static loading/release and independent checks (`contact-offset50-static-main06`), measured minimum gap 0.0499965755 mm. The full curved mesh must still pass the original 10 nm gate, and contact-offset sensitivity/convergence remains required.

The candidate imports the original flexible 220 mm S prop, retains its initial 18-degree pose and 24 mm axial clearance, and exports complete surfaces for all six body pairs. Only original handle/base nodes receive prescribed tool translation; tissue nodes retain finite springs and original remote hard boundaries. Prop initial Young's modulus is 0.25 MPa with nu=0.45 using uncalibrated Ogden m2; tissue uses uncalibrated Ogden m6 with source initial shear and bulk moduli. These candidate laws do not preserve the old SNK1 large-strain response.

This run requests only a **quasi-static** interval through 0.55 s / 25.515 mm handle command, with native subdivision allowed. It is not an animation or dynamic recovery test. All complete surfaces are independently checked for endpoint intersection and 10 nm separation along saved-state chords. Native self-contact response is not configured yet; independent checking includes self-collision and must reject any crossing. Full insertion, dynamic time convergence, self-contact response, unloading/recovery, visual review, all 24 props and public integration remain outstanding. Wait for its completion notification; do not poll or restart it.

### Actual visual inspection

`inspect_febio.py first-contact-main01` exports only actual source/native coordinates, checks input hashes and node order, and reuses the existing four-view capture through browser-local response overrides at the same 3027 address. The public preview and trajectory are not replaced. All eight rest/last captures complete with zero page errors under `first-contact-main01/diagnostic-native/`.

Viewed `rest-front.png`, `last-section.png` and `last-entry.png`. Appearance remains rejected: bilateral adnexa are absent from the mechanically exported model, the vaginal wall is smooth without modeled rugae, and the remote support tissue reads as a slab. The front cut shows uterine cavity/cervical canal and the side cut separates uterus/bladder/rectum, but those features do not satisfy the full reference-image requirements. Existing static illustrative adnexa/folds are intentionally omitted from moving exports because mechanical coupling has not been solved. Adding those static decorations to passing screenshots would not resolve this defect. No contact deformation is present in the last accepted main01 state, which is still pre-contact.

`first-contact-adaptive-main02/diagnostic-native/` now also contains eight actual rest/last views, zero page errors, and an inspected last-entry image. These show the rejected tiny contact state, not an accepted deformation result. Initial capture exceeded a 60 s wrapper deadline after preparing native snapshots; the existing capture command resumed those already-prepared files without repeating simulation or changing published data.

`first-contact-offset50-main03/diagnostic-native/` contains eight actual rest/last captures with zero page errors; `last-entry.png` was inspected. Tissue deformation at this shallow prefix is about 12 micrometers and is not a visually validated full insertion. Anatomical appearance defects listed above remain unresolved.

### Public playback regression observed and repaired

A read-only check found the public preview had changed to 439 frames with `delivery.kind=mechanism-illustration`, while `/output/trajectory.bin` returned 404 and the file was missing. This investigation had not published that dataset. No matching exporter process remained running. The 439-frame preview is preserved in `public-playback-repair-main01/preserved-mechanism-preview.json`; the complete pending mechanism binary and its source files remain untouched in `output/fast-animation/`.

The matching previous 962-frame `playback-baseline` preview/trajectory pair was verified by shape/size and restored from `output/fast-animation/previous-playback/`. Restored trajectory size is 1479698376 bytes, SHA-256 `111c38c96dad091cfe9599278d1e21d850c9303e10dd81ad60a21bc7dec3bdda`. HTTP Range now returns 206 with the exact total size. Actual desktop and mobile full five-phase playback, pause/step/scrub/reset and geometry-view checks pass with zero page errors. Evidence: `public-playback-repair-main01/restoration.json`, `viewer-restored-main02/publication-observation.json` and `viewer-restored-main02/output/viewer-check.json`. Public model/motion acceptance remains false; no new FEBio result was published.

A subsequent read-only observation found the public page updated again to a **matching** 439-frame `mechanism-illustration` preview and 515758272-byte trajectory, with Range 206. This complete publication was preserved. The original browser check assumed report records excluded the initial frame; this dataset includes it, so the check incorrectly requested frame 439 instead of 438 at recovery. `check_viewer.py` now determines the index offset from record/frame counts and rejects inconsistent counts. Fresh `viewer-current439-fixed-main04` desktop/mobile checks pass all five phases, controls and geometry views with zero page errors. That is the latest observed public state; the preceding 962-frame restoration is historical. The mechanism illustration remains explicitly `modelAndMotionAccepted=false` and supplies no evidence for these native FEM contact checks.

### Support and units decision

Original tissue support energy is `0.5 * (25*dt)^2 * m * ||x-rest||^2` in the BDF1 scaled objective. Its continuum spring is therefore k=625*m in N/m for mass in kg. In FEBio's N/mm/tonne/s units, the same coefficient is `625 * mass_tonnes` N/mm. Source tetrahedra retain their full shared-node topology; lumped nodal masses use per-region source density and one quarter of each incident tetrahedron's mass. Original hard boundaries remain separately represented. `febio_mesh_audit.py` reconstructs masses with a separate cross-product volume calculation and checks every spring coefficient and axis.

`mass damping` C=15 supplies the continuum force -15*m*v. This matches the continuum coefficients, not the original explicit/lagged BDF1 time discretization. The support coupon solves `q''+15*q'+625*q=625*sin(2*pi*t/0.4)` through 0.4 s, then compares free decay against its independent closed form until 2 s. The failed coarse generalized-alpha comparison is retained and prevents treating all timestep choices as equally accurate.

`febio_restart_probe.py` separately tests real interruption, disk dump and native `-r` continuation against an uninterrupted dynamic support run. Source evidence is hashed before/after; copied output files and the checkpoint isolate continuation writes. Every resumed sample must match the direct run, with the same times and complete node IDs. Initial `native-restart-coupon-main01` at dt=0.2 ms reaches a 120 s control-run deadline before any restart stage; it is not a restart success or failure. `native-restart-coupon-main02` at the already-verified 1 ms support step passes: actual interruption leaves a complete prefix through 0.264 s; native continuation completes 2 s; all 2001 sample times match the direct control, maximum displacement difference 1.00003e-13 mm, and every protected source artifact hash is unchanged. The full rejected contact checkpoint is not used in these coupons. This establishes native restart fidelity on the support coupon, not acceptance or loadability of any full-model checkpoint.

### Native convergence floor and retained failures

The original dynamic contact coupon (`contact-dynamic-run01`, average acceleration, dt=50 ms) finishes but fails settling: final displacement 0.000353727 mm and speed 0.595645 mm/s. With rho-infinity=0.5, `contact-alpha-main02` and `contact-alpha-refined-main03` settle near zero but fail native convergence before completing the interval. Logs show squared force residuals around 1e-27 N^2 and impossible relative displacement requests near coordinate roundoff. The contact coupon now uses `min_residual=1e-24` N^2, still 10000 times stricter than the upstream 1e-20 default. Independent CCD, positive volume, 1e-4 mm final displacement and 1e-4 mm/s final speed gates were not changed. All failed runs remain separate.

The support coupon has much smaller forces and retains `min_residual=1e-28` N^2. Its initial default-floor run fails the analytic comparison; an excessively small 1e-32 setting later fails at 1.952 s near roundoff. These are scale-specific native convergence controls, not relaxation of physical acceptance checks.

`febio_runtime.py` centralizes executable/build hash checks, task-local DLL PATH, bounded threads and native process evidence. Existing system PATH and Python installations are unchanged. Six probe/runtime modules pass the targeted Ruff check; structural graph targets are unindexed, so graph zero-impact results do not establish coverage. There is no Git worktree in this workspace.

## Trigger and current evidence

The quality-limited entrance refinement with the original nu=0.45 materials inverted a reproductive tetrahedron. Combining that refinement with the tested nu=0.49 inlet bulk response avoided that particular collapse through the committed prefix, but the next proposed step exceeded the existing perineal strain limit. This does not establish that changing constitutive models will solve the full problem; geometry, supports, contact, material calibration and numerical convergence remain unresolved.

`rounded-entry05-refined-bulk49-load-probe` stopped normally after 1451.85 s of computation. Its last committed state is 0.65 s/native frame 82. The rejected proposal is 0.655 s and passes independent surface CCD. Exact regional diagnosis identifies perineal cell 574477, rest center approximately [1.282, -6.345, 1.008] mm, at the posterior entrance connection. Its maximum principal stretch is 1.61850028, yielding engineering strain 0.61850028 against the unchanged declared limit 0.6. Utilization is 1.03083380035, matching the live observer. Vaginal utilization is 0.89619914 at the same proposal. These are authored numerical limits, not clinical thresholds.

Evidence is under `models/pelvic-rebuild/output/rounded-entry05-refined-bulk49-load-probe/`: `report.json`, `strain-stop.json`, `native-frame-stats.ndjson` and `material-diagnostic-rejected.json`. Actual rest/load views were captured. The new `diagnose_material.py --rejected` reports proposed and committed times separately and locates maximum-strain cells; its calculation reproduces the live rejection value. Ruff passes for the diagnostic and the new isolated probe.

## Search-first decision

- Installed libuipc Python bindings expose StableNeoHookean and ARAP as solid elastic models. The inspected interface has no Gent/Ogden solid binding or Python callback for supplying a GPU constitutive energy and its derivatives. No existing backend source or installed package was modified.
- Source inspection of libuipc did not identify an existing Gent/Ogden implementation to enable. Extending that CUDA backend requires a native build; nvcc is absent from the current toolchain search.
- Official FEBio source includes several hyperelastic tissue models and contact solvers. Its source is MIT licensed. Official binary downloads require website login; GitHub release v4.13 has no downloadable binary asset. The Python packages found are interfaces, not solver binaries.
- This machine has Visual Studio 2022 C++ tools and bundled CMake under `D:/VS2022BuildTools`, although those tools are not on PATH.

Decision: **Adopt for a bounded capability test**, building the pinned official FEBio source in an isolated temporary directory. This is not a decision to replace the complete solver or change the public viewer. No discarded pelvic solver, geometry or material implementation is imported.

Official source: https://github.com/febiosoftware/FEBio/tree/v4.13

Pinned commit: `32ae206ff4881dfb54f62296cd1558e58ed9fcc6`.

Build guide: https://github.com/febiosoftware/FEBio/blob/v4.13/BUILD.md

Current source directory: `C:/Users/Administrator/AppData/Local/Temp/opencode/febio-material-probe-4.13`. Build output, source license, exact commands and launcher are recorded under `models/pelvic-rebuild/output/febio-material-capability/`.

The initial build disables optional dependencies, including MKL, and uses Skyline for small capability checks. The later isolated MKL2024/Pardiso build and frozen-tissue scale test supersede that initial capacity limitation, as detailed above. They do not establish complete coupled-model acceptance.

## Independent material check prepared

`models/pelvic-rebuild/febio_material_probe.py` prepares two 1 mm cubes with 27 nodes and eight hex8 elements. The outer boundary prescribes homogeneous simple shear, while the central node remains free and must recover the affine equilibrium solution. Loading from gamma=0 to 1 is followed by unloading to zero. This is a controlled material coupon, not prescribed tissue motion in the pelvic model.

Both Ogden cases use the same initial shear modulus G=0.02 MPa and bulk modulus corresponding to nu=0.49. The two exponents are m=2 and m=6, with the source's coefficient convention c1=2G. These parameters test capability; they are not fitted pelvic material values.

Independent closed forms at J=1:

- m=2: shear stress G*gamma; energy G*gamma^2/2.
- m=6: shear stress G*gamma*(1 + 4*gamma^2/3 + gamma^4/3); energy G*(gamma^2/2 + gamma^4/3 + gamma^6/18).

The script checks every element's measured stress, energy and volume ratio, the free center displacement, interval completion and zero final stress. The harder material has a peak shear stress 8/3 times the m=2 case at gamma=1, confirmed by both native builds. The material checks pass; they do not establish pelvic parameter calibration.

For a fresh material verification, use a new evidence label and choose the verified build report:

```text
py -3.12 models/pelvic-rebuild/febio_material_probe.py --label <new-label> --build-report models/pelvic-rebuild/output/febio-material-capability/pardiso-build-mkl2024/build-report.json
```

Use a fresh label for any further run. Inspect native logs on failure; do not loosen the analytic checks. Small contact and frozen tissue sparse-capacity checks now pass as detailed above. Complete prop contact, self-contact response, full loading/withdrawal/recovery and actual visual acceptance remain separate requirements.

CLI inspection after launching the initial build found a verification-wrapper issue: FEBio's `-info` option prints the version but does not itself disable its interactive prompt. If the wrapper times out at that post-build version query, distinguish that from a compiler failure. Source-confirmed `-info -norun` prints the information and intentionally returns code 1 through the command-line parser. Recheck the build command's actual exit status and the expected version output before producing a corrected build report; do not label the overall model passing on that basis.
