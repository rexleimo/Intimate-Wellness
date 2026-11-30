# Native pelvic replacement acceptance gate

Date: 2026-11-28. Verdict applies to production replacement, not merely to whether the experimental modules compile.

Later same-day update: the production TypeScript Worker received explicit time-budget and nonconvergence failure handling, documented in [the stall audit](contact-stall-audit.md). It still does not import or run the native experiment. The native replacement verdict below remains rejected.

VERDICT:
retry_budget: 3 remaining: 2

FILES_REVIEWED:

- `app/pelvic-wasm-runtime.ts`, lines 1-11 (added): shared initialization, retry after initialization failure.
- `app/pelvic-wasm-tissue.ts`, lines 1-127 (added): native assembly, collision binding, entrance attachment and material checks.
- `app/pelvic-wasm-rod.ts`, lines 1-103 (added): original-profile collision lofts, joint springs, drive and pose/length measurement.
- `app/pelvic-wasm-surface-query.ts`, lines 1-48 (added): accelerated sampled visible-surface validation.
- `app/pelvic-wasm-experiment.ts`, lines 1-80 (added): bounded integration, explicit numerical rejection, geometry ownership and disposal.
- `app/pelvic-contact-solver.ts`, lines 14-18 (read, unchanged in this experiment): reference numerical acceptance policy.
- `app/contact-simulation.worker.ts`, lines 1-29 (read, unchanged): still invokes the TypeScript solver.
- `app/contact-mechanics.ts`, lines 163-199 (reviewed): temporary native timeline adapter removed; reference timeline retained.
- `tests/pelvic-wasm.test.mjs` (added): accelerated/exhaustive agreement, finite ends, invalid inputs, disposal, retained buffers and explicit rejection.
- `scripts/benchmark-pelvic-wasm.mjs` and `scripts/helpers/rapier-soft-contact-probe.mjs` (added): reproducible primitive and anatomical rejection gates.
- `package.json`, lines 12-20 (changed): native contract tests and benchmark commands, lint/default-test coverage.
- `docs/research/pelvic-solver-performance.md` (updated): model assumptions, rejected results and production boundary.
- `docs/verification/pelvic-wasm-minimal.json` and `docs/verification/pelvic-wasm-cycles.json` (generated evidence).

CHECKS:

- PASS — `npm run check`.
- PASS — `npm run lint`: zero errors, one unrelated unused-variable warning at `app/scene.tsx:99`.
- PASS — `npm run build`: production build succeeds; chunk-size warnings remain.
- PASS — `npm run test:pelvic-wasm`: 5/5 contract and validation tests. This does not certify native physical acceptance.
- PASS — `npm run test:contact-streaming`: 3/3 reference worker regression tests.
- FAIL / REJECTED — `npm run benchmark:pelvic-wasm -- --minimal --output docs/verification/pelvic-wasm-minimal.json`: exit 1. Hull maximum sampled penetration 1.721 mm; cone 0.962 mm, both above 0.1 mm. Ball and capsule probes remain separated.
- FAIL / REJECTED — `npm run benchmark:pelvic-wasm -- --suite --output docs/verification/pelvic-wasm-cycles.json`: exit 1. Original M, original L and rigid clear M reject before holding or withdrawal. Independent exhaustive gaps agree with the accelerated checker.
- INCOMPLETE — `npm run test:contact`: exceeded the 30-second command budget, no completed suite result. Do not count it as passed. The complete reference pelvic suite and browser checks were not rerun for this rejected, non-integrated native experiment.
- UNAVAILABLE — git baseline/diff: workspace is not a Git repository. The structural graph contains zero indexed nodes; its zero-risk response is not coverage evidence. Reviewed source and targeted import searches instead.

CODE:

> const limit = pelvicConstraintLimit(state);
> if (limit) throw new PelvicWasmValidationError(state, limit);

An inadmissible state terminates the experiment. No rollback state is returned as a successful application frame, and no unvalidated force or energy values are published.

VALIDATION:

REJECTED — score: 0.0, complete: false,

missing:

- Native contact separation within the existing 0.1 mm criterion for original-sized props.
- Completed loading, holding, loaded reversal, withdrawal and rebound for original M/L and rigid M.
- Whole-cycle performance evidence meeting the responsive simulation objective.
- Reconciled material response, actuator force, pressure and energy measurements.
- Production Worker adapter, browser behavior and native resource lifecycle evidence after integration.
- A completed broader regression run after a viable replacement exists.

next_actions:

- Establish a validated collision/contact representation, with measured coverage and error bounds, before resuming backend integration. The current convex native path is rejected by the recorded probes.
- Rerun all anatomical cycle gates and independent visible-surface checks once that representation passes minimal contact cases.
- Measure completed-cycle latency separately from failure latency; retain the reference physical clock.
- Validate force/work and material behavior before defining a native `ContactFrame` adapter.
- Integrate only an accepted solver into the Worker, then run browser/resource tests and complete reference regressions.
