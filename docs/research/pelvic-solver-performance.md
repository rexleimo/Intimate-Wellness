# Pelvic solver performance reassessment

Date: 2026-11-28. User rejects improved initial playback as a sufficient solution to long contact computation. Priority is a credible, responsive complete simulation. This note audits the current implementation and records a rejected experimental native backend. The production worker still uses the TypeScript solver.

## Actual current scale

A temporary instrumented copy of the current original-M solver reported:

| Quantity | Count |
| --- | ---: |
| All physical particles | 398 |
| Vaginal wall particles | 228 |
| Rod particles | 34 |
| Elastic edges / bends | 1,545 / 236 |
| Regional couplings / tetrahedral volumes | 267 / 360 |
| Material length limits | 1,040 |
| Inner/outer wall and rim contact samples | 2,688 |
| Finite cervical face samples | 413 |
| Embedded cervical/uterine surface samples | 36,395 |

The three displayed parts have 5,610 vertices and 10,416 triangles in total. Rendered object count therefore conceals a much larger contact workload. Dense edge and face sampling of the embedded surfaces accounts for most contact samples.

The default output interval is 1/48 second. It is split into three substeps. Each substep permits up to 2,560 main iterations for a flexible profile, or 5,120 for a rigid profile, plus stabilization and finishing passes. These are limits, not measured iteration counts for every frame. Distant-region rejection and active-sample lists already exist; nevertheless candidate refresh and residual evaluation revisit many samples.

Each mobile rod contact relinearizes and solves the rod mobility system, and can refresh its spatial index. Contact, material, length and planar repairs alternate. A difficult repair can invalidate a preceding constraint, producing long iteration and rollback paths. Failed advance can also invoke a hold solve at the retained position.

## Evidence and limits

The historical [v14 diagnostic](../verification/pelvic-regional-contact.md#current-local-candidate) records numerical rejection at the original-M peak. A saved-state request for another 1.25 mm took about 30 seconds and did not attain the complete request. The later controlled probe of a saved loaded state exceeded a 60-second command limit; it produced no completed frame and is not a pass.

The earlier incremental-loading change establishes approximately three-second initial usability. Its 23.91% result measures one embedded-query benchmark. Neither measurement establishes acceptable full-cycle latency. The anatomical model and contact result remain unvalidated; expensive computation does not establish accuracy.

## Why games are relevant

Real-time applications separate detailed rendering, simulation geometry and collision processing. They use collision acceleration, persistent contact management, controlled iteration budgets and selective simulation. Soft tissue deformation introduces harder constraints than ordinary rigid-body motion, but the current scene size does not by itself justify minute-long preparation.

The current design has a coarse particle cage, but still drives dense embedded surface sampling through expensive sequential contact operations. A coherent contact formulation and collision representation need evaluation together. Simply reducing iteration counts would require the same independent penetration, rod-length and material checks to remain satisfied.

## Rust / WebAssembly decision

Rust/WASM is appropriate for a numerical simulation kernel. The project already depends on `@dimforge/rapier3d-compat@0.21.0`, a WASM physics engine. Its installed type definitions include soft bodies, surfaces, cells and deformable colliders. The current pelvic contact solve uses custom TypeScript instead of this engine. Availability of these APIs does not establish that the existing anatomical model can be substituted directly.

Reference: [Rapier initialization](https://rapier.rs/docs/user_guides/javascript/getting_started_js/) and [soft-body architecture](https://rapier.rs/docs/user_guides/javascript/soft_bodies/).

Recommended order:

1. Establish a minimal real contact case with a wall and original-size rod. Record per-step time, actual iterations, active contacts, residual reduction and rejection reasons. Include a loaded reversal case.
2. Evaluate a coupled solve and collision representation using the installed Rust/WASM engine before extending the custom solver. Preserve correspondence between collision geometry and the displayed surface; independently check penetration and material bounds.
3. Run the numerical world in the existing worker, with contiguous buffers and batched stepping. Keep rendering in Three.js. Add surrounding structures only after each increase passes numerical and performance checks.
4. Use complete loading, holding and withdrawal as the acceptance workload. Target interactive 30–60 fps on the designated desktop hardware and measure slower devices separately. This is a target to test, not an achieved result.

Porting the existing nested loops to Rust alone will not repair nonconvergence, eliminate repeated solves or ensure physically admissible geometry. A replacement must demonstrate both throughput and correct constraints before it becomes the application default.

## Native experiment: rejected, not a replacement

The local experiment uses the installed `@dimforge/rapier3d-compat@0.21.0` engine. The runtime, tissue assembly, articulated rod and independent surface checker live in `app/pelvic-wasm-*.ts`. `createPelvicWasmExperiment` returns experimental numerical states, not application `ContactFrame`s. No UI or worker imports it. There is no automatic fallback, production backend selection or validated native force adapter.

The original trial adapter took multi-megabyte world snapshots and retried reduced advances, then restored a previous state when every trial failed. That could spend substantial time producing a stationary sequence while the contact problem remained unsolved. It has been removed. The current experiment uses bounded time steps and the reference solver's acceptance policy; an inadmissible state throws `PelvicWasmValidationError`, preserves diagnostic geometry, and rejects further stepping. Disposal frees the native world, including on construction errors.

### Physical assumptions requiring validation

- All coordinates remain in meters. Visible prop ring radii and lengths are unchanged. Collision geometry uses 48-sided circumscribed convex lofts. These may overestimate concave portions within a link; they are not an exact replica of the visible shape.
- Flexible props use native rigid links, spherical impulse joints and implicit angular spring motors with bending stiffness derived from `EI / spacing`. Rigid props use a single rigid body with several colliders. A kinematic guide and prismatic motor drive the root. Joint separation is checked independently at every output state.
- The tissue has 594 particles, including the 458 visible wall vertices. A sandwich of edges, thickness and shear springs replaces the reference wall formulation. Apical and regional tetrahedral volume constraints remain, but their native softness is a modeling approximation. Regional affine couplings are approximated by reciprocal springs; this changes their constitutive response.
- The entrance attachment uses native planar joints. `JointData.generic` masks **locked** axes: only `LinX`, aligned with the entrance tangent, is locked. The earlier inverted mask was incorrect. Wall and apical material limits and tetrahedral orientation are checked after stepping; they are not all imposed as native hard constraints.
- The wall collides through its explicit deformable surface. Cervix and uterus collide through conservative hull surfaces skinned to the coarse cage, while detailed visible organs retain the reference affine binding. That difference also needs validation under load.
- The installed package's spherical joint factory returns a generic JavaScript wrapper. The experiment uses the public `SphericalImpulseJoint` wrapper explicitly so its angular motors can be configured. This addresses the wrapper API mismatch; it does not establish contact correctness.
- Contact impulses, actuator reactions, pressures, bending work and total energy have not been reconciled with the reference model. The experiment exposes none of them as UI force or energy values. No material calibration or physiological validity is claimed.

### Reproducible contact diagnosis

Run from the project root:

```sh
npm run test:pelvic-wasm
npm run benchmark:pelvic-wasm -- --minimal --output docs/verification/pelvic-wasm-minimal.json
npm run benchmark:pelvic-wasm -- --suite --output docs/verification/pelvic-wasm-cycles.json
```

Both benchmark commands intentionally exit with code 1 when acceptance is rejected. A passing contract test suite verifies checks and failure handling; it does not turn a rejected physical benchmark into acceptance.

The minimal probe uses the same open soft tube, pinned distal ring, material, time step and 9 mm guide motion for four rigid shapes. It then holds the body at its attained position. All 120 steps, spanning 0.5 physical seconds, are inspected. Separation is measured independently at tube vertices, edge midpoints and face centers. Balls and capsules use analytic distance checks; the hull uses its actual convex face planes. These sampled checks are necessary evidence, not a proof of separation over every point of every triangle.

| Native collision shape | Maximum sampled penetration | 0.1 mm criterion |
| --- | ---: | --- |
| Ball, radius 4 mm | 0 mm | Pass for this probe |
| Convex hull approximating the same ball | 1.721 mm | Reject |
| Capsule, radius 4 mm | 0 mm | Pass for this probe |
| Cone | 0.962 mm | Reject |

The ball and capsule results suggest a different collision representation may be useful. They do not justify replacing the original varying-radius props with larger capsules. Any alternative must establish its coverage and approximation error before use. The minimal probe narrows the failing path to this soft-surface/convex-contact configuration; it is not a proof that every Rapier convex contact is defective. Increasing contact frequency, impact substeps, smaller integration steps, changing surface orientation and trialing a rounded hull did not establish acceptance in the anatomical experiment. A temporary triangle-mesh alternative exceeded a 20-second command budget before completing its 120-step probe; this is not an acceptable whole-cycle performance result.

### Anatomical cycle gate

Each case requests the reference 301-state loading/holding/withdrawal schedule with a 1/48-second output interval and 1/240-second native integration target. It stops at the first state violating the unchanged acceptance policy: contact residual at most 0.1 mm, relative rod joint residual at most 0.001, positive tetrahedral volume ratio, finite geometry and material ratio at most 1. Full visible surface vertices, edge midpoints and face centers are checked independently at rejection.

| Original-size case | Accepted states / 301 | First rejected frame (zero-based) | Visible penetration | Time to rejection, including setup/checks |
| --- | ---: | ---: | ---: | ---: |
| Original M, flexible | 41 / 301 | 41 | 0.681 mm | 2.345 s |
| Original L, flexible | 39 / 301 | 39 | 0.398 mm | 2.120 s |
| Clear M, rigid | 49 / 301 | 49 | 12.294 mm | 2.183 s |

These are failure latencies, **not completed-cycle timings or speedup measurements**. Holding, loaded reversal, full withdrawal and rebound were not reached. The independent exhaustive gaps agree with the accelerated checker at each rejected state. Raw reports: [minimal contact](../verification/pelvic-wasm-minimal.json) and [anatomical cycle gate](../verification/pelvic-wasm-cycles.json).

### Decision and remaining boundary

Keep this engine configuration experimental. Reject the direct substitution of the reference solver with the current native assembly: it fails geometric acceptance and has no completed-cycle performance evidence. Do not weaken penetration limits, shrink the visible props, report an uncomputed force as zero, or integrate a frozen rollback sequence into the production worker.

A replacement still requires a validated collision/contact formulation. Possible next work is a measured analytic primitive cover with a proven geometric error bound, or a dedicated Rust/WASM contact kernel that handles the actual swept profile and coarse tissue constraints coherently. Either route must pass the original M/L and rigid M full cycles, loaded reversal, material/length/volume checks, force/work reconciliation and browser worker resource tests before the default backend changes. This repository does not yet implement that successful replacement.

## Reported waiting at 60–70%

The [fresh stall audit](../verification/contact-stall-audit.md) confirms the displayed percentage counts completed frames, while the transition into withdrawal occurs near 64% of the schedule. Controlled current-source loaded-state replays performed millions of sample visits without returning within five seconds. The interactive pelvic Worker now aborts overdue work and rejects numerical-failure frames before publishing them; the page reports the reason and stops playback. This contains a failure. It does not repair the coupled numerical formulation, complete the Rust/WASM migration or establish whole-cycle speed.

## Dedicated Rust kernel: current gate remains rejected

The dependency-free prototype in `simulation/pelvic-contact` is a second experiment, separate from Rapier. Production still invokes the TypeScript solver. Neither a validated `ContactFrame` adapter nor native force/friction/work reporting is implemented.

The current kernel assembles coupled XPBD rows, projects mobility into rod-length and boundary tangent spaces, and detects contact against the profile centerline actually used for display. Its tapered-surface derivative includes movement of the projected material coordinate under rod rotation; a finite-difference test covers the point and both rod endpoints. Cervical face derivatives currently use numerical differentiation, which remains a performance limitation. Volume response now uses logarithmic volumetric strain with the reference small-strain modulus and a candidate-orientation check. This is a constitutive change requiring validation, not established physiological accuracy.

An intermediate variant completed 301 states in approximately 15.4 seconds of kernel time, but latched the attained advance after reaching one material bound. That prevented subsequent loading from testing whether the tissue could redistribute. **Withdraw that run as acceptance evidence.** Likewise, successful saved-state segments from older binaries are diagnostic replays, not fresh completed cycles of the current kernel.

The current controller retains the same requested displacement and physical duration while retrying finer integration steps. It rejects an underachieved forward request unless a separate active-constraint tangent-cone solve establishes local blocking. Two small geometry tests distinguish a tapered shaft blocked by an inextensible rim from a constant-radius shaft that remains free to slide at the same material bound. These tests do not establish blocking or convergence for the anatomical model.

Latest reproducible current-binary prefix: [raw report](../verification/pelvic-kernel-current-prefix.json). Original M accepted 81 states through zero-based frame 80, attained 106.373 mm advance, and had maximum independently sampled visible penetration 0.06680 mm. Kernel time was 25.665 seconds; the last frame alone took 2.784 seconds. A separate full 301-state invocation exceeded a 55-second command budget and did not produce a completed-cycle report. This is a **correctness prefix and a performance failure**, not a replacement backend.

The raw prefix report records both the WASM SHA-256 and serialized model SHA-256. Reports without a matching binary hash, and reports explicitly carrying `resumedFrom`, must not be presented as fresh current-binary acceptance. The accelerated independent checker is supplemented by the exhaustive checker on rejection; both are sampled visible-surface checks rather than a continuous collision proof.

Current verification commands:

```sh
cd simulation/pelvic-contact
cargo test
cargo build --target wasm32-unknown-unknown --release
cd ../..
node --experimental-transform-types scripts/benchmark-pelvic-kernel.mjs --frames 81 --output docs/verification/pelvic-kernel-current-prefix.json
```

Remaining acceptance gaps: coupled convergence at the requested motion, acceptable whole-cycle latency, fresh original M/L and rigid M complete cycles, loaded withdrawal and rebound of the final formulation, force/friction/energy reconciliation, production model serialization and WASM ownership, and actual complete browser animation. Keep the experimental kernel outside the production Worker until these pass.
