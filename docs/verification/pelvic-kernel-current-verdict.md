# Current dedicated-kernel verdict

This records an unsuccessful implementation attempt. It does not close the simulation/performance task.

VERDICT:

FILES_REVIEWED:

- `simulation/pelvic-contact/src/lib.rs` (changed): requested motion, integration refinement, rejection and FFI.
- `simulation/pelvic-contact/src/equilibrium.rs` (added): coupled constraints, root mobility, volumetric response and linear iteration.
- `simulation/pelvic-contact/src/contact.rs`, `contact-gradient.rs`, `query.rs` (changed/added): displayed-profile contact, derivative and spatial queries.
- `simulation/pelvic-contact/src/feasibility.rs`, `repair.rs` (added/changed): local blocking certificate and material repair.
- `scripts/benchmark-pelvic-kernel.mjs` (changed): independent checks, replay and binary/model provenance.

CHECKS:

- PASS: `cargo test` — 8 tests, including tapered-contact finite differences, exhaustive query comparisons, material complementarity, two rim-blocking cases, requested-motion/time preservation and actual withdrawal after certified holding.
- PASS: `cargo build --target wasm32-unknown-unknown --release`.
- PASS: `npm run check`.
- PASS with existing warning: `npm run lint` — unused `aspect` in `app/scene.tsx`; zero lint errors. This command does not cover the new Rust crate or new kernel benchmark.
- PASS: `npm exec --offline -- oxlint scripts/benchmark-pelvic-kernel.mjs` — zero warnings and zero errors for the kernel benchmark.
- PASS: rebuilt WASM SHA-256 equals the digest recorded in the current prefix report.
- PREFIX ONLY: current-binary original M, 81 accepted states, 25.665 seconds kernel time. See `pelvic-kernel-current-prefix.json`.
- FAIL: current-binary complete-cycle invocation exceeded its 55-second command budget. No complete-cycle result was returned.
- NOT VERIFIED: production browser playback, all-prop cycles, force/friction/work and energy consistency.

CODE:

> // Refine physical integration while retaining the same requested motion and elapsed time.
> // A smaller, merely admissible advance cannot stand in for a converged requested step.

VALIDATION:

REJECTED — score: 0.0, complete: false

missing:

- Credible coupled convergence at the requested motion and acceptable whole-cycle latency.
- Fresh complete original M/L and rigid M cycles with independent geometric/material/length/volume checks.
- Validated native force/friction/energy outputs, production adapter and actual browser animation.

next_actions:

- Resolve the coupled linear/nonlinear solve and preserve multiplier consistency; profile difficult accepted frames and rejected trials.
- Re-run complete cycles from the initial model using the same recorded WASM binary, including loaded reversal and final rebound.
- Implement and verify native outputs and lifecycle before switching the production Worker.
