# Independent pelvic model

This is the new standalone model requested after the atlas-based integration failed. Geometry is generated exclusively from `dimensions.json`; no anatomy mesh, landmark export, old wall, scene, or contact solver is imported from the application. The prototype dimensions are modeling choices, not patient measurements or a capacity guarantee.

The vaginal wall, vault, cervix and uterus form one conforming tetrahedral volume with a shared thickness interface. Inner and outer wall vertices belong to the physical volume. Render surfaces are its boundary faces. Tissue movement must come from dynamics, including during withdrawal and recovery.

Generate the fine mesh and native scene:

```text
node --experimental-transform-types models/pelvic-independent/build.mjs
python models/pelvic-independent/install-engine.py
node models/pelvic-independent/run-python.mjs compile.py
node models/pelvic-independent/run-blender.mjs --audit
node models/pelvic-independent/run-blender.mjs
```

The original 24 prop specifications remain external inputs and retain their dimensions. Full original-S loading, holding, withdrawal and natural recovery are required before integration into the page. The website remains closed.

Status: full original-S loading is **NOT ACCEPTED**. The latest independent SOFA run reaches 140.273431 mm accepted advance, then exceeds the material-strain limit at 1.21878125 s. Hold/withdrawal/recovery are not reached. Exact saved geometry is clear, but large wall/organ displacement and incomplete anatomical support remain unresolved. See the SOFA section below. The following MuJoCo results describe earlier experiments.

The earlier MuJoCo Core 4.0.1 scene has 1,778 nodes, 5,334 degrees of freedom and 5,256 tetrahedra across three material regions. Complete Cartesian node triples preserve native stiffness assembly; tendon equalities preserve the entrance plane. `diagexact` improves the native constraint inertia calculation. No tissue coordinates are projected or reset during a step.

The complete 1 s force-and-release experiment reaches 2.750080 mm peak displacement and 0.000048021 mm final displacement. Minimum element volume ratio is 0.964791; all 101 saved states pass the independent Blender boundary-intersection audit. Runtime is about 269 s, so this is not an interactive backend. This verifies a 0.1 N external-load experiment only.

```text
node models/pelvic-independent/run-python.mjs -m unittest -v test_native_model
node models/pelvic-independent/run-python.mjs audit-props.py
node models/pelvic-independent/run-python.mjs verify-free-response.py
node models/pelvic-independent/run-python.mjs verify-free-response.py --resume
node models/pelvic-independent/run-blender.mjs --audit --trajectory
node models/pelvic-independent/run-blender.mjs --trajectory --frame peak
node models/pelvic-independent/run-python.mjs verify-loading.py
node models/pelvic-independent/run-python.mjs verify-loading.py --resume
node models/pelvic-independent/run-blender.mjs --loading original-S --frame final
node models/pelvic-independent/run-blender.mjs --audit --loading original-S
node models/pelvic-independent/run-python.mjs inspect-loading-failure.py
```

Verification commands run for approximately 40 wall-clock seconds, then save a native integration checkpoint. `--resume` requires matching model, scene, engine and verification-code hashes. `status: paused` is incomplete; failed runs cannot resume as accepted runs. Copy evidence before starting a new run. A rendered `final` frame is the last recorded state, which may be paused or failed; its `snapshot.json` records that distinction.

Loading uses the original unscaled prop mesh, articulated bending mechanics, a 10 N force cap, and a 228 mm feed request (220 mm length plus 8 mm overtravel). It separately records requested feed, actual advance, length beyond the entrance plane, strain, volume, penetration and recovery. `native_step.py` retries invalid native steps from the preceding integration state, down to 0.03125 ms. All rejected attempts remain in the report; refinement is not proof of time convergence or an admissible physical stop.

The refined run fails at 0.68559375 s, with 44.896019 mm actual advance and 45.601890 mm requested. Element 40 has signed volume ratio -0.010839; the final snapshot has six independently detected boundary intersections. Contact penetration is 0.031917 mm and entrance-plane error is 0.101658 micrometres at that failed state, so passing those two checks is insufficient. Hold, withdrawal and loaded recovery have not been reached. See `output/verification-verdict.md` for the complete verification boundary.

`--coarse` selects separate diagnostic geometry under `output/coarse/` for build and free-response verification. Coarse results cannot substitute for fine-grid acceptance. See `DECISIONS.md` for mechanical assumptions and failed alternatives.

Observed coarse run: 0.1 N applied from 0.02 to 0.12 s, then removed; simulation continued without a recovery target to 1.0 s. Maximum displacement 2.401787 mm, final displacement 0.000015489 mm, minimum signed volume ratio 0.977554. The 101 saved snapshots have zero nonadjacent boundary intersections in the independent Blender audit. This does not establish continuous contact safety, fine-grid convergence, or any result for the 220 mm original S prop.

## Independent SOFA evaluation

Latest full-protocol attempt: `output/frozen-sofa-c7a5b7a5116e/`, completed with **FAIL**. It reaches 140.273431 mm accepted advance, then exceeds the unchanged material-strain limit at 1.21878125 s. The worst upper-wall element crosses principal stretch 2.2; reduced timestep does not permit the next step. Saved trajectory and exact accepted/rejected endpoints are independently free of intersections. Loaded shape review shows substantial wall elongation and coupled organ motion; the model still lacks anatomical attachments, neighboring organs and bone support. See its `STRAIN-DIAGNOSIS.md`. No full rerun is active. Full loading, neighboring anatomy, convergence and page integration remain unaccepted.

The preceding `260b2ec28714` run stopped on an allocation exception at 109.584801 mm. Its nominally rejected state duplicated accepted geometry; this reporter defect was corrected. The new run passes that interval without an allocation exception, but does not prove the historical root cause. `MATERIAL-CANDIDATE.md` records a separate finite-extensibility reference and specimen tests. It is not installed in the pelvic scene and supplies no selected/calibrated material parameter.

The portable SOFA 26.06 backend uses the same shared volume and material inputs, sparse implicit integration, a projected entrance plane, and native frictional surface contact. `tissue.py` integrates support stiffness by rest volume, preserving 50 N/m total translational stiffness. Uniform nodal support is a backend-comparison diagnostic. Source geometry is unchanged.

Every proposed tissue segment is checked with IPC Toolkit CCD and the cubic tetrahedral determinant, including interior extrema. This covers straight interpolation between numerical endpoints; it does not certify exact continuous dynamics or prop containment. Native warnings, invalid/missing materials, non-finite states, and aggregate contact errors above 1e-10 reject a run. Short runs report `passed: false` because the full 1 s protocol is incomplete.

```text
node models/pelvic-independent/run-python.mjs verify-sofa-response.py
node models/pelvic-independent/run-python.mjs verify-sofa-response.py --uniform-support
node models/pelvic-independent/run-python.mjs verify-sofa-response.py --coarse
node models/pelvic-independent/run-python.mjs verify-sofa-response.py --timestep 0.0005 --label sofa-damped-volume-halfstep
node models/pelvic-independent/run-python.mjs compare-responses.py
node models/pelvic-independent/run-blender.mjs --audit --response sofa-damped-volume-response
node models/pelvic-independent/run-blender.mjs --response sofa-damped-volume-response --frame peak
```

These uninterrupted native runs take minutes and need a process lifetime longer than short tool timeouts. They do not support mid-run restart. Previous matching JSON/NPZ files are archived before replacement. Reports bind model, scripts and trajectory hashes and detect input changes during execution. Prefix `sofa-damped-` identifies corrected damping; earlier `sofa-volume-*` and `sofa-uniform-*` results used incomplete regional damping and remain diagnostic history.

Concurrent workspace edits were observed during long runs. The reproducible validation copy is `output/frozen-sofa-3cf10f3a2861/`, with a content manifest, its own source/configuration files, and separate outputs. Its existing interpreter and portable SOFA binaries are shared. Use its `run.py` launcher when reproducing that exact snapshot; do not silently substitute later workspace sources.

All four frozen corrected-damping responses and independent trajectory audits have now completed. See `output/frozen-sofa-3cf10f3a2861/VERIFICATION.md`. Fine volume-support peak is 2.666473 mm; final displacement is 0.000056421 mm. Coarse/fine peak difference remains 9.73%, so convergence is not established. No contact was exercised in these runs.

Subsequent native force probes confirm negative Rayleigh damping power under contact compression; see `output/frozen-sofa-ec6f39974396/DIAGNOSIS.md`. `native/` and `viscosity.py` evaluate a separate objective strain-rate viscosity candidate. Neither that candidate nor the workspace's mass-only diagnostic configuration replaces the standard mechanics or grants loading acceptance.

The contact fixture also had mismatched context/integration time steps. That error is now fixed and covered by a position/velocity consistency regression. `output/frozen-sofa-3f87dff38d5e/VERIFICATION.md` records two complete 1 s, 0.1 N contact/release/recovery runs for the native objective-viscosity candidate, including independent trajectory audits. Tangent Rayleigh still fails with nonfinite constraints in the corrected-step comparison. A passing plane fixture is not a passing tissue or original-prop contact cycle.

`output/frozen-sofa-54d270a9347a/VERIFICATION.md` completes the objective-viscosity fine/coarse/half-step comparison. Actual multiplier measurement confirms that the tissue recovery runs do not exercise force-bearing self-contact. The new SOFA original-S protocol is implemented separately in `verify-sofa-loading.py` and `sofa_prop.py`, with a tested native rigid-joint matrix adapter. The shallow-BVH attempt `8be83bcdd5bb` was interrupted for computational cost. The deeper-tree attempt `f9a286d11733` stopped at 0.506 s on a conservative IPC proximity query, with no endpoint intersections. Its `VERIFICATION.md` records full-surface diagnostics. Current attempt `output/frozen-sofa-ef3c8de13c18/` partitions the same linear motion under unchanged CCD defaults and restarts the complete protocol from rest. Every subsegment must pass; unresolved checks still reject. Inspect its final report before interpreting it as a completed cycle.

`verify-sofa-materials.py` compares 54 native/analytic constitutive fixtures. `verify-sofa-contact.py` exercises a single tetrahedron against a plane, including a force/contact/release cycle. `mechanics-contact-candidate.json` is an experimental Neo-Hookean/contact configuration; it does not replace `mechanics.json`. Fixture success is not original-prop loading evidence. See `DECISIONS.md` and the frozen validation report for scope and failures.

The contact candidate uses mass-only damping after `verify-sofa-dissipation.py` demonstrated positive damping power from compressed tangent-Rayleigh material. Low-load contact and natural release pass at 1 ms and 0.5 ms; the 0.1 N contact stress case still fails. Exact results and commands: [contact candidate evidence](../../docs/evidence/pelvic-coupled-repair/sofa-contact-candidate-2026-11-29.md). Select `--mechanics mechanics-contact-candidate.json --label <separate-output-name>` for its full-tissue force/release experiment.
