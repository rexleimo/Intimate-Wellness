# Pelvic rebuild — clean start

**Delivery contract, corrected 2026-11-30:** this is one model-and-insertion-animation feature, delivered at the original `http://127.0.0.1:3027/`. Preserve the working playback while repairing model appearance and motion internally. Replace the published dataset only after the complete replacement passes validation. Static candidate exports cannot overwrite existing playback. Any temporarily restored old dataset must be labeled as a playback baseline with effects still awaiting correction; it is not fulfillment of the requested model repair. The separate user-facing 3028 staging address has been closed.

This directory implements the user's 2026-11-29 instruction to replace the existing modeling and simulation route. Anatomy is authored from new CAD sections. No anatomy mesh, tetrahedra, dimensions file, solver, trajectory, or renderer is imported from `app/` or `models/pelvic-independent/`.

The only carried-forward product input is the original unscaled prop catalogue, exported independently from its source asset. Geometry, tissue supports, GPU contact scene, validation and viewing outputs belong here.

Model coordinates use metres in simulation and millimetres in the CAD recipe: x left/right, y anterior/posterior, z superior/inferior. Anatomy is a declared educational approximation informed by `docs/research/pelvic-anatomy-and-accommodation.md`, not patient-specific geometry. The canal, vault surrounding an intruding cervix, uterine cavity, bladder and rectum are separate anatomical spaces.

The new backend is libuipc on CUDA: coupled rigid/deformable energy minimization with continuous collision detection and line search. Installed engine availability and completed simulations are separate checks. Native success never substitutes for independently measured geometry or a visible result.

Status: **playback restored; requested model/motion repair remains NOT ACCEPTED**. The original 3027 viewer serves the last complete `closed-wall-entry-03` demonstration, explicitly labeled as an old playback baseline with effects awaiting correction. The user's rejected anatomy/motion have not been declared fixed. Revision-04/05 candidates remain internal work. See [restoration verification](../../docs/verification/pelvic-playback-restoration-20261130.md) and [current evidence](CLOSED_WALL.md).

The subsequent complete-circumference request, CCD diagnosis and adaptive integration work are tracked in [complete wall and insertion](CLOSED_WALL.md). This remains the same new model; no old anatomy or solver was reintroduced.

## Open the new model

```sh
node models/pelvic-rebuild/serve.mjs
```

Open <http://127.0.0.1:3027> and use “播放” for the restored complete demonstration. The default camera focuses on contact while retaining the complete circumferential wall, shown transparently. “全景” frames the whole original-scale prop; “入口” gives an oblique close view. Desktop/mobile play, pause, step, scrub and reset have been checked against the restored data. There is no autoplay.

The currently served playback baseline is `closed-wall-entry03-recovery-60mm`, revision `closed-wall-entry-03`, 962 poses over 7.3 seconds. Its model/effects remain awaiting correction. The matching Blender download contains static anatomy and the initial assembly, not a baked animation. Internal candidates must not replace this playback with a static pose.

- `output/pelvic-rebuild.blend`: Blender document with full anatomy, anterior dissection, sagittal section and reference collections.
- `output/pelvic-rebuild.png`: anterior dissection render.
- `output/pelvic-rebuild-exterior.png`: complete reproductive exterior.
- `output/pelvic-rebuild-section.png`: sagittal view including partial bony landmarks.
- `output/pelvic-rebuild-insertion.png`: complete wall and original-scale prop, initial static assembly.
- `output/anatomy.step`: editable CAD solids.
- `output/anatomy.msh`: tetrahedral mesh.
- `output/anatomy.json`: solver geometry, material assumptions and provenance.

## New geometry and product boundary

The three solid domains include a curved, flattened vagina, vault surrounding the projecting cervix, narrow cervical canal, triangular uterine cavity and rounded fundus. The corpus bends anteriorly. Bladder neck and urethra form a continuous outlet, while the rectum has an ampulla, anorectal bend and lateral superior turn. Current mesh counts and independent closure/intersection results are in `output/rest-check.json`.

`anatomical_references.py` owns the bilateral tubes, ovaries, fimbriae, broad/ovarian ligament surfaces, illustrative mucosal folds and partial sacral/pubic landmarks. These are clearly marked static references. They are omitted from simulation exports; they are not FEM tissues or computed supports. `section_geometry.py` intersects actual tissue tetrahedra and clips boundary faces, retaining the lumens rather than filling all boundary loops.

`export-props.mjs` imports only the existing product parser/catalogue to retain the user's 24 original unscaled products. `build_prop.py` welds coincident seam vertices and tetrahedralizes original-S without decimation or surface smoothing. A bidirectional nearest-vertex check confirms its boundary matches the original surface to 1 nm after rigid placement. The current simulator implements original-S only; exporting 24 products is not 24-product simulation coverage.

## Simulation and verification scope

`simulate.py` builds a new libuipc CUDA scene. Tissue and the original-S prop are deformable tetrahedral solids with explicit Stable Neo-Hookean parameters. Only the prop's handle target moves. Regional supports have fixed rest targets; viscous forces are mass-proportional and dissipative. Gravity is zero in this mechanism fixture. Native self-contact remains enabled for every body in the retained configuration.

Every candidate frame is checked for finite positions, positive tetrahedral determinants and continuous boundary separation with IPC Toolkit. Tight Inclusion checks a 10 nm absolute gap at 0.1 nm tolerance with rescaling 1.0; the default 0.8 inflated the forbidden gap by 20% of its starting separation, which falsely rejected some resolved contacts. Crossing and sub-minimum-gap tests remain rejecting. `adaptive_steps.py` uses native BDF1 checkpoints and rollback to halve failed integration steps, with explicit minimum step and recovery failure handling. The handle follows physical accumulated time; no tissue target follows insertion depth.

Inputs are hashed and frozen at run start; input drift rejects the report. Failed states are saved separately from accepted frame prefixes. `report.accepted` means the requested interval completed those geometry checks, **not overall model acceptance**. `verify_cycle.py` additionally requires all five phases, recorded input provenance, declared tissue-strain bounds and displacement/speed recovery of each tissue body before playback. Materials, regional supports, real-time performance, neighboring fascia/pelvic-floor/bone support and spatial/time convergence remain uncalibrated or unverified.

On the **superseded first geometry**, frozen `output/final-rest` completes 0.1 s and `output/final-original-S` rejects step 27 at 0.27 s. The latter reproductive minimum volume ratio is 0.997284 and prop ratio 0.995835; the independent continuous surface check blocks the step. A 2 ms run and alternative broad phase also reject that geometry's first-contact transition. The complete dynamics must be revalidated against revision 02; these earlier times and metrics are not results for the current model.

The requested 60 mm handle travel is external drive displacement, not achieved penetration depth or a bodily limit. The original default 120 mm travel remains unverified. The archived revision-03 demonstration completed loading, holding, withdrawal and passive recovery; those results do not establish current revision-04 behavior. The recovery gate is explicitly `max(0.2 mm, 10% of peak displacement)` and 1 mm/s for each tissue body; these are numerical demo tolerances, not clinical criteria.

## Reproduce

```sh
node models/pelvic-rebuild/run.mjs anatomy.py
node --experimental-transform-types models/pelvic-rebuild/export-props.mjs
node models/pelvic-rebuild/run.mjs build_prop.py
node models/pelvic-rebuild/run.mjs mesh_checks.py
node models/pelvic-rebuild/run.mjs check_entry_path.py
node models/pelvic-rebuild/run.mjs -m unittest test_rebuild test_resume_state test_native_recovery test_native_resume -v
node models/pelvic-rebuild/run.mjs simulate.py --label unique-rest-label --duration .1 --rest
node models/pelvic-rebuild/run.mjs simulate.py --label unique-cycle-label --duration 7.3 --travel .06 --min-dt .000078125
node models/pelvic-rebuild/run.mjs verify_cycle.py unique-cycle-label
node models/pelvic-rebuild/run.mjs prepare_view.py --run unique-cycle-label
py -3.12 models/pelvic-rebuild/check_viewer.py
```

To publish a candidate cycle after solving, run `node models/pelvic-rebuild/run.mjs verify_cycle.py <label>`, then `node models/pelvic-rebuild/run.mjs prepare_view.py --run <label>`. The exporter rejects an incomplete or failed cycle and checks each actual float32 display segment before replacing the static data. Physical timestamps are retained when adaptive steps vary.

Full-precision accepted frames are written incrementally to `<label>/trajectory.f64`, with committed metadata in `trajectory.json` and `frames.ndjson`. They are read with memory mapping rather than stacked in host memory. To continue a compatible committed run, use a new label and `--resume <previous-label>` with the same `--dt`, `--travel`, `--stiffness`, rest setting, `--contact-distance`, `--contact-resistance` and `--native-cfl` policy. Source and geometry hashes must match; native resumed coordinates must match the committed final frame.

New runs persist `run.json` before native initialization. If a killed process never writes `report.json`, resumption validates startup metadata, frozen input hashes, contiguous journal indices, physical timestamps and native frame order. It reads only the manifest-committed prefix, tolerating extra uncommitted bytes while rejecting truncated committed data. Two generations of native dumps protect the interval between native dump and trajectory commit. Rejection history and observed native status travel with the committed checkpoint. Recovery never creates an acceptance report for the interrupted run. Legacy interrupted runs without startup provenance cannot be resumed by guessing settings; earlier `.npz` trajectories remain diagnostic only.

The solver prepares trajectories offline; the published player streams saved frames. A fresh solve is expensive and must pass its own checks. `run.mjs` uses the directory's isolated Windows venv. Install its pinned dependencies from `requirements.txt`; browser checks additionally use the installed Python Playwright and Chrome. Blender static generation uses `blender --background --factory-startup --python models/pelvic-rebuild/render_blender.py` in a separate process after a static viewer export.

See [decision and verification](VERIFICATION.md) for exact checks and missing acceptance gates.

For long-run diagnostics, `audit_entry_motion.py <label> --committed-prefix` and `inspect_motion.py <label> --committed-prefix` read committed poses without creating a final acceptance report. For a separate staging server, set `PELVIC_DATA_ROOT=<runtime-root>` and `PELVIC_VIEWER_PORT=3028`; set `PELVIC_VIEWER_URL` and `PELVIC_CHECK_ROOT` when running `check_viewer.py`. Defaults retain the normal 3027/output behavior. The consistent rounded-entrance experiment and its remaining acceptance steps are recorded in [the handoff](../../docs/handoff/pelvic-consistent-entry-20261130.md).
