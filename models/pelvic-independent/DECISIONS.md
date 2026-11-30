# Independent model decisions

The user rejected continued changes to the previous anatomy/solver integration. This directory owns a new model generated solely from its declared dimensions. It does not import application code. Its mesh, native simulation scene, trajectories, Blender files and quality evidence live together.

## Geometry

One connected tetrahedral volume represents the vaginal wall, annular vault, cervical tissue and closed uterine fundus. A 48-node interface joins both thickness layers at the cervix. Shared faces disappear from the external boundary. Display vertices are actual volume nodes; no displacement target or normal extrusion is used during simulation.

Rest dimensions are explicit uncalibrated prototype assumptions. The 24 original prop geometries are exported without scaling into `inputs/props.json`; that external input has no anatomical data. Success is not defined as making an arbitrarily long prop fit.

## Native mechanics

Search-first decision: evaluate native MuJoCo flex collision and finite-element mechanics in a local virtual environment. The original 3.9.0 experiment diverged three steps after a 0.1 N load; its artifacts are retained under `output/mujoco-3.9/`. The active experimental backend is `mujoco-core==4.0.1`, whose Windows wheel supplies the `discrete` integrator and implicit elastic metric. Different material regions share the same node bodies, so their force transfer does not rely on separate visual bindings.

- [MuJoCo flex](https://mujoco.readthedocs.io/en/stable/XMLreference.html#deformable-flex)
- [Material law](https://mujoco.readthedocs.io/en/stable/XMLreference.html#flex-elasticity)
- [Implicit metric convergence](https://github.com/google-deepmind/mujoco/blob/4.0.1/src/engine/engine_metric.c)

Material moduli and maximum strains remain 20/80/30 kPa and 1.2/0.8/0.6. Poisson ratio 0.45 and Rayleigh damping 0.01 s are additional uncalibrated assumptions. This engine's Saint Venant–Kirchhoff law is intended for finite rotations and small strains; it is not clinical evidence for large tissue strains. Its soft contact constraints still need independent penetration checks. Engine convergence alone is not acceptance.

Distributed springs attach the tissue to a fixed surrounding support frame, with a total translational stiffness of 50 N/m per axis. Entrance vertices retain radial freedom in their attachment plane. Mass-proportional support drag is 22.2222/s; 4.0.1 requires its implementation through zero-gain passive actuator damping because flex-node joint damping is rejected by the compiler. These are dissipative forces, not prescribed recovery trajectories. This first standalone tissue model has no neighboring bladder/rectum or anatomical bone collision surface yet. Full anatomical boundary acceptance therefore remains pending.

The installed 4.0.1 XML schema rejects the former `contact internal` parameter; positive element volumes must be checked independently at every time step. Its IPC mode documents support for 2D flexes and frictionless supported contacts, so it is not enabled as a supposed solution for this thick 3D frictional tissue. Native contact constraints alone cannot establish continuous collision safety.

The initial two-slider entrance left part of the stiff system on the matrix-free fallback and failed at 1 ms. All tissue nodes now have three Cartesian sliders, with fixed-tendon equalities enforcing the original entrance plane. All 1,778 tissue nodes enter native stiffness assembly. The 2,000-iteration budget and 1e-10 tolerance now support the complete 1 ms force-and-release test. The plane residual is checked separately against 0.2 micrometres.

Rest inverse-weight estimates produced excessive equality compliance during contact. Enabling the native `diagexact` flag reduces a 0.1 N axial entrance-load residual from 1.013 micrometres to 0.00997 micrometres. Increasing equality stiffness alone did not resolve it. This changes numerical regularization, not the masses, geometry, modulus or acceptance thresholds. The current-metric diagonal still does not include every flex-coupling contribution; no claim of an exact global constraint solve is made.

`--coarse` builds a separate 602-node/1,764-element resolution study with identical dimension parameters and materials. Its polygonal tissue volume is 60.516 ml versus 62.780 ml for the fine mesh, so coarse success cannot substitute for spatial convergence. Fine outputs and the application remain independent of that diagnostic.

TetGen remeshing was also evaluated. Default facet merging changed volume, and preserving every boundary triangle produced worse slender elements. Neither candidate was adopted. `remesh.py` writes a separate candidate only when its checks pass.

## Evidence boundary

Mesh topology, static triangle separation, unloaded stability, force transmission, and free recovery are separate gates. Prop loading additionally needs unchanged input geometry and length, measured contact and material limits, complete loading/holding/withdrawal, and an explicit physical or numerical stop. No candidate is installed in the application before those gates pass.

## Original-S loading

The unchanged exported S surface has 22,658 vertices and 45,312 triangles. Its float32 vertex checksum and 220 mm length are checked before native compilation. Native rest vertices reproduce its rigid placement within 1e-10 m. A declared 1 micrometre triangle collision thickness is required by the engine; source vertices are not offset or scaled.

Twenty-eight articulated links preserve centerline material length. Ball joints use EI/L bending springs with the existing 300 kPa prop modulus. Isotropic torsion, circular-section lumped inertia, 1,000 kg/m³ density and a base-only fixture are prototype assumptions, not material calibration. The contact-only flex emits a compiler warning about absent flex passive forces: its mechanics are supplied by the articulated link joints. That warning is retained; runtime numerical warnings fail verification.

The drive has 5,000 N/m stiffness, 10 Ns/m damping and a 10 N force cap. It requests 228 mm feed, including the entire 220 mm prop plus 8 mm overtravel, over 2 s; holds 0.5 s, withdraws over 2 s and leaves 1 s for natural recovery. This is a force-limited experiment. Length beyond the entrance plane is not a volumetric containment certificate, and prescribed full-depth insertion has not been demonstrated.

The first fixed-step run failed at 25.240837 mm advance due to entrance-plane drift. With `diagexact`, a from-rest run reached 44.929075 mm at 0.686 s, then exceeded contact penetration tolerance: 0.142161 mm versus 0.1 mm. Its minimum volume ratio was 0.447753. Neither failure is an anatomical capacity result. Archives `output/approximate-inertia-1795931919005` and `output/approximate-inertia-1795932538458` retain the respective scenes and evidence; despite the shared archive prefix, the latter scene enables `diagexact`.

Adaptive integration retries the same commanded input from the preceding complete native state, with a 1 ms maximum and 0.03125 ms minimum timestep. It never repairs tissue coordinates after solving. Bounds and rejected attempts are saved with the checkpoint. Failure at the minimum step remains a failure. This controls numerical admissibility; temporal and spatial convergence still require separate evidence.

The refined from-rest run fails at 0.68559375 s / 44.896019 mm advance. Element 40 near the entrance, with nodes `[6, 7, 31, 631]`, has volume ratio -0.010839. Its smallest principal stretch is 0.008710, indicating severe local compression. The independent boundary audit detects six intersections in the final frame. This remains a numerical/mechanical-model failure: no loaded hold, withdrawal, natural recovery or anatomical capacity result exists.

The native SVK law has no infinite energy barrier as the deformation determinant approaches zero, and the current engine does not supply the former tetrahedron inversion constraint. Reduced timestep and exact entrance diagonals do not establish volume admissibility. A replacement needs a tested constitutive/inversion treatment together with common contact solving, using the same input dimensions and declared material assumptions. SOFA has completed separate force-response experiments, but is not an accepted loading backend. Neo-Hookean remains an experimental configuration, not a validated full-loading fix.

## SOFA mechanics and evidence

The SOFA rod candidate is owned by `sofa_prop.py`, with engine-independent catalogue integrity in `prop_profile.py` and the unchanged 5.52 s request schedule in `loading_protocol.py`. It carries the original surface on 28 rigid links with bilateral mapped-endpoint ball joints, 300 kPa EI/L rotational springs and the same 10 N saturated axial drive. It retains the former prototype mass/inertia assumptions. `native/assembled-joint-spring.cpp` adapts SOFA's own joint differential force to sparse matrix assembly because the shipped component omits it and the matrix-free solver is incompatible with native constraint correction. Finite-rotation native/direct comparisons and whole-rod axial acceleration pass before tissue loading. This remains an experimental backend adapter, not an accepted physical model.

`mechanics-viscosity-rod.json` enables native local-minimum intersection filtering for the full-resolution catalogue surface. Moduli, support, friction, 1 micrometre numerical clearance and all independent acceptance limits remain unchanged. The separate plane-contact full cycle has exactly the same saved trajectory as the unfiltered candidate. Exact-surface IPC rejection remains mandatory for every tissue/rod motion segment; local filtering is not itself a continuous-contact certificate.

Full-resolution rod collision uses native BVH depth 18. Rest-step timing identified depth 6 traversal as the major cost; standard collision models with depth 18 reduce native time from roughly 14.7 s to 0.65 s with identical measured constraint/motion results. A custom per-rigid-element filter did not resolve the cost and was rejected. All native prop self-collision remains enabled. Current loading evidence belongs to `frozen-sofa-f9a286d11733`; the previous shallow-tree run was interrupted and cannot be treated as a failed material-capacity experiment.

The `f9a286d11733` attempt stops at 0.506 s on an IPC conservative-distance query. Endpoint audits find no intersections. The retained diagnostic chord has eight candidate pairs with geometric separation lower bounds above 12.7 micrometres; IPC 1.6.1 adds up to 100 micrometres of effective separation. `surface_contact.py` now partitions rejected linear motions and requires the same default IPC check to pass on every subsegment, with a depth-12 bound. No CCD tolerance, rescaling, contact clearance, material or rod limit changes. Every unresolved leaf rejects the whole step. The union of certified subsegments covers exactly the original linear path; no simulated geometry is moved. This removes conservative whole-query rejection without treating end-state separation as continuous proof. Regression checks retain tunneling and endpoint-contact rejection. `frozen-sofa-ef3c8de13c18` reruns from rest; full loading remains unaccepted. Exact accepted/rejected geometry is now retained on failure, while native restart remains unsupported.

Latest candidate evidence is in `output/frozen-sofa-3f87dff38d5e/VERIFICATION.md`. Two separate defects have been demonstrated: tangent damping can be indefinite at finite deformation, and the old plane fixture used mismatched scene and animation time steps. The latter invalidates those historical contact trajectories. A native objective strain-rate-viscosity candidate with consistent time steps passes the complete plane-contact/release/recovery protocol at 1 ms and 0.5 ms; full original-prop loading remains unaccepted.

Portable SOFA 26.06.00 supplies sparse implicit FEM and frictional Lagrangian constraints. Its experimental `CCDTightInclusionIntersection` adapter failed at rest with allocation errors or excessive runtime and was rejected. Native proximity contacts generate forces; IPC Toolkit independently rejects intersecting endpoint-to-endpoint linear motions. The determinant polynomial is checked at endpoints and internal stationary points. Rejection ends an experiment; no coordinate repair or prescribed recovery is applied.

Support stiffness is integrated from reference tetrahedra: one quarter of each cell's volume goes to each vertex, normalized to 50 N/m total. An affine-force/refinement regression tests the integration. This removes arbitrary equal-per-node weighting, but does not eliminate mesh error or the coarse/fine polygonal volume difference.

The first complete SOFA uniform-support run differed from MuJoCo by 12.7367% in peak displacement. Identical-state diagnostics showed matching nodal masses and elastic forces (about 1e-7 relative norm error), but differing moving-state forces. Native `material.rayleighStiffness` adds to the implicit matrix, while `EulerImplicitSolver` uses its global coefficient in the current-velocity RHS. The first setup therefore omitted part of the intended damping force. Its exact source is archived in `output/runs/sofa-matrix-only-source/`.

The correction uses native global stiffness damping and exact native diagonal cancellation of support-spring damping: `D = alpha*M + beta*(K_tissue + K_support) - beta*K_support = alpha*M + beta*K_tissue`. Declared coefficients remain unchanged. The cancellation is algebraic assembly compensation, not a separately selected negative physical damping law. A rigid-translation regression verifies that only mass drag remains. MuJoCo's SVK damping is an edge-based finite-step law, so exact equivalence with tangent Rayleigh damping at finite deformation is not assumed.

A Python force-field alternative querying native matrix assembly inside a force callback caused a segmentation fault. It was rejected and moved to `output/runs/rejected-python-damping/`. Current scenes use native force fields. Corrected response files use `sofa-damped-`; the frozen copy isolates verification from concurrent workspace changes.

Default constraint termination uses the aggregate error (`allVerified=False`, `scaleTolerance=False`, tolerance 1e-10). SOFA's per-block termination can stop with a larger summed error. Experimental configurations may exercise that option, but independent acceptance still rejects an aggregate error above 1e-10. Neither the acceptance tolerance nor the original material/rod bounds is relaxed.

A one-micrometre numerical contact-clearance experiment starts contact forces before exact surface touch without moving source vertices. It is separately declared in the experimental mechanics file. The standard tissue configuration retains zero clearance. Sustained plane contact is a narrower test than contact/loading/release, 3D self-contact or prop containment.

SVK and Neo-Hookean force fixtures match analytic compression, shear and rotation formulas at the same Young moduli and Poisson ratios. Neo-Hookean's logarithmic determinant energy diverges toward zero positive volume, but a finite solver step can cross that domain unless its nonlinear algorithm enforces admissibility. Constitutive agreement alone does not authorize full loading or page integration.

## SOFA adaptive integration

`ef3c8de13c18` fails at 0.549 s with four independently confirmed tissue/prop intersections near the entrance. Exact accepted geometry at 0.548 s is clear. A reconstructed 1 ms step reproduces failure within 1.19 nm. Steps of 0.5/0.25/0.125 ms still intersect, but 32 steps of 31.25 microseconds cover that interval with original mechanics. Cone expansion/unfiltered alternatives were not adopted. See that snapshot's `DIAGNOSIS.md`.

New candidate `frozen-sofa-19b77892fe03` retries invalid native trials by restoring mechanical/context state and halving dt, down to 31.25 microseconds. Eight successful steps allow doubling up to 1 ms. Every scene context receives the new dt; changing root.dt alone broke position/velocity consistency in regression. Active-contact fixture and actual original-S rollback comparisons pass after correction; S endpoint difference is below 4.3e-11 m. This is in-process rollback for the present memoryless model, not general restart support. All original bounds remain strict; minimum-step exhaustion is numerical failure. Full from-rest validation remains required.

## Retaining distinct native contact features

The adaptive `19b77892fe03` run fails at 0.87696875 s, after 78.394068 mm accepted advance. Blender and IPC confirm four cross-body intersections. The native detector includes the crossing edge, but `BaseUnilateralContactResponse` merges it with a neighboring edge because their contact-point pair squared distance is below its fixed `1e-8` threshold. Replaying that rule predicts exactly the observed 300 rows. Smaller steps and cone expansion do not fix this stop.

`native/feature-friction-contact.cpp` retains all detected candidates and reuses SOFA's native friction law, mappings and constraints. `mechanics-feature-contact.json` opts into that response through the existing `sofa_contact.py` owner. It adds neither geometric offsets nor contact exclusions. Strict residual rejection remains necessary because extra constraints can worsen conditioning. A two-independent-point impact/release regression demonstrates the original spatial-merge defect and corrected behavior; a full plane cycle and feature-response rollback comparisons pass. The actual failed local step passes with 306 rows and independent clear geometry. Full from-rest validation belongs to `260b2ec28714`, remains pending, and still uses adaptive integration for the earlier feature-transition issue.

## Allocation-failure evidence

The feature-preserving `260b2ec28714` run reaches 109.584801 mm accepted advance before an allocation exception at 1.048 s. Its accepted and nominally rejected coordinate arrays are identical; no invalid endpoint was actually captured. The exception handler now records a rejected endpoint only for a newly measured proposal. Checkpoint/animation fault-injection regression covers this distinction. Stage/resource journaling and full traceback are added in `c7a5b7a5116e` without changing mechanics or acceptance limits.

Windows exhaustion events and low available commit support investigating system pressure. Fresh-scene small-step replay succeeds, and a short checkpoint/no-checkpoint plane comparison shows similar memory growth. Neither establishes the exact cause of the long-run exception. No memory-related bypass, coordinate reset, weaker contact gate or unrelated-process termination is used. The subsequent `c7a5b7a5116e` run passes the old allocation point but fails at the material-strain boundary; it does not prove an allocation fix.

## Material-limit and loaded-support evidence

`c7a5b7a5116e` reaches 140.273431 mm accepted advance at 1.21875 s. The next 31.25-microsecond step takes vaginal element 2196 from principal stretch 2.199891908 to 2.200053943, above the unchanged 2.2 limit. Its volume remains positive; independent saved-trajectory and exact-endpoint audits have zero intersections. This does not establish a physical capacity stop or complete loading cycle.

Loaded inspection and material-path measurements show 53.954 mm peak wall motion, 42.074 mm cervical motion and a wall meridian length ratio of 1.679. The existing volume-weighted support springs have no anatomical ligament/bone attachment structure or neighboring-organ contact. Those omissions must be addressed before accepting the loaded shape.

`gent_candidate.py` supplies an isolated finite-extensibility reference with six passing constitutive tests and three force-release shear-specimen checks. No Jm parameter is selected or inferred from acceptance limits; no scene uses the candidate. Limiting an isochoric invariant does not guarantee maximum-principal-stretch admissibility. Native assembly, parameter provenance, anatomical support, complete loading and convergence remain open. See `MATERIAL-CANDIDATE.md`.

## Contact candidate and damping passivity (earlier experiments)

The contact pipeline now has one owner, `sofa_contact.py`, shared by the tissue scene and fixture. Explicit `physics` input and `--mechanics` select a candidate without replacing `mechanics.json`. Startup hashes and end-of-run drift checks reject mixed-version verification.

`verify-sofa-dissipation.py` establishes that beta=0.01 tangent-Rayleigh damping can inject energy into compressed material undergoing rigid spin. For Neo-Hookean at 0.9 axial compression its measured net damping power is +2.3856941e-5 W. Mass-only damping gives -1.2569421e-7 W, matching the independent negative-power formula. Correct matrix/RHS assembly therefore does not imply a passive finite-deformation damping law.

`mechanics-contact-candidate.json` uses Neo-Hookean with alpha=22.2222/s and beta=0, plus 1 micrometre numerical clearance. The changed damping assumption is explicit and experimental; it is not a calibrated viscosity or a validated replacement for every load case. The 0.001 N contact/release sample passes at 1 ms and 0.5 ms. Its 0.1 N counterpart still crosses the plane at 0.048 s. This active failure remains a gate; successful lower-load experiments cannot replace it. See `docs/evidence/pelvic-coupled-repair/sofa-contact-candidate-2026-11-29.md` from the project root.

The candidate's fine-tissue 1 s force/release experiment completes with 3.046527 mm peak and 0.000076301 mm final displacement. All 1,000 linear segments and 101 independently audited Blender snapshots pass geometry checks. No contact activates in that run, and its 227.69 s runtime is not interactive. These narrower results justify retaining the candidate for further evaluation, not adopting it for original-prop loading.
