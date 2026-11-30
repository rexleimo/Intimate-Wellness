# Original M frame-71 computation cost

Status: factor-refresh implementation validated locally; full repair NOT ACCEPTED.

The user's 17% waiting screenshot shows playback reaching the last delivered original M frame. At that time only clear M had an installed complete trajectory. `use-contact-simulation.ts` attempts the original M saved file, then falls back to a streaming Worker. The actual pelvic Worker budget is 60 seconds per frame and unlimited total time. `contact-study.tsx` stops scheduling animation frames when playback reaches the available prefix and resumes on a later delivery. A computation error terminates the Worker and displays failure. The screenshot depth is consistent with frame 51 of the recorded original M trajectory; the user's live browser frame count was not captured.

## Evidence and change

- `original-M-300-1795921622902.json`: from rest accepts frames 0–70; frame 71 exceeds 300 seconds. This is a numerical computation failure, not a physical limit.
- `replay-original-M-1795921943249.json`: complete frame-start state, original source, CPU profiling enabled. Frame 71 succeeds in 220.489727 seconds, no rejected substep, full 1/48 second integrated.
- `frame71-current.cpuprofile` under `aios/temp/pelvic-coupled-repair`: large self times in primal solve (about 42 seconds), primal multiply (23 seconds), Schur solve (21 seconds), factorization (13 seconds) and matrix assembly (12 seconds).
- Saved first quadratic: 7,033 constraints, 1,314 coordinates and 876,237 nonzero gradient entries. Original solve: 6.445184 seconds, 3,182 PCG iterations, 23 factorizations, 33 multiplier iterations. Direct current-working-set factor: 5.060943 seconds, 7 PCG iterations, 68 factorizations, 14 multiplier iterations. Both satisfy 1e-9 primal and dual displacement criteria.
- `replay-original-M-1795922280091.json`: same complete frame-start state with factor refresh after a working-set change. Completes in 148.316722 seconds, no rejected substep or limit, physical time 1/48 second. Contact residual 1.721492e-10 m, rod relative error 1.234024e-11, bone gap −5.161795e-11 m, nonlinear stationarity 2.017904e-7. Maximum position difference against the earlier replay is 1.075284e-6 m; maximum previous-position difference is 7.696447e-9 m. Timing conditions differ (profiling and other work), so these are observed runtimes, not a controlled speed ratio.

Production changes only the condition for refreshing the primal factor. Every piecewise quadratic, line search, multiplier update and feasibility threshold remains in force. PCG still corrects linear residuals and remains the fallback when direct factorization is unavailable. The change does not make the solver real time: 148 seconds for one frame still exceeds the browser budget.

Incremental assembly took 7.544475 seconds; 16-iteration-triggered refresh 6.351789 seconds; an equivalent triangular-loop rewrite 6.341238 seconds; adding violated constraints in batches 36.944410 seconds. These experiments stay under `aios/temp/`; none is adopted.

## Cache and pending work

Before editing, backed up both source files and the prior manifest in `.backup-20261129/pelvic-linear-refresh-1795922373522`. The prior installed clear M file was hash-compared with its accepted candidate, then archived there. Timeline version is now `pelvic-coupled-v7-2026-11-29`; manifest has no entries until fresh validation succeeds.

Serial numerical/geometry/install validation was started, then stopped when the user requested service shutdown:

```text
node --experimental-transform-types scripts/precompute-pelvic-timelines.mjs original-M clear-M --step-ms=300000
```

Background ID: `sh_225527273001wjzKf3mtvqhW0L`. The process was explicitly terminated during original M frame 70 after accepting frames 0–69. Its exit code 1 is an interrupted run, not a completed numerical failure verdict. No complete candidate was generated or installed; clear M did not start. The Vite service on port 3016 and the verification process tree are stopped, with no remaining listener or matching process. Code and existing evidence are retained; validation remains incomplete.

The current-source shared regression completed successfully under `sh_22554d6220016Q1yuYT8WY2NzL`: 92/92 tests passed, zero failures, cancellations or skips, duration 179.255854 seconds. It includes bowel, organ, playback, Worker, timeline-file and native tests. The catalogue cases in these shared suites do not substitute for the coupled pelvic loaded catalogue.

```text
node --experimental-transform-types --test --test-concurrency=1 tests/pelvic-study.test.mjs tests/organ-study.test.mjs tests/contact-mechanics.test.mjs tests/contact-streaming.test.mjs tests/pelvic-wasm.test.mjs tests/contact-computation.test.mjs tests/pelvic-timeline-file.test.mjs
```

The graph target was not indexed. Incremental graph update returned no nodes; post-edit change detection was degraded by unavailable Git history. Those empty results are not evidence of no dependents. Direct source review covered `pelvic-quadratic-solve.ts`, `pelvic-primal-factor.ts`, `pelvic-schur-factor.ts`, `pelvic-constraint-system.ts`, the coupled tests and the Worker/playback path.

## Verification checkpoint

retry_budget: 3 remaining: 3 (full-cycle evidence still pending; no completion claim)

VERDICT:
FILES_REVIEWED:
  - app/pelvic-quadratic-solve.ts: lines 80-124 (changed factor refresh)
  - app/pelvic-timeline-file.ts: lines 1-16 and 117-126 (changed version, inspected rejection)
  - app/pelvic-primal-factor.ts: lines 48-171 (unchanged)
  - app/pelvic-schur-factor.ts: lines 6-69 (unchanged)
  - tests/pelvic-coupled.test.mjs: lines 125-201 and 242-309 (existing independent metric/KKT checks)
CHECKS:
  - npm run check: PASS
  - npm run lint: PASS (existing unused aspect warning at app/scene.tsx:99)
  - npm run build: PASS (existing chunk-size warning)
  - npm run test:pelvic-coupled: PASS (30/30, no skipped tests)
  - node --experimental-transform-types --test tests/pelvic-timeline-file.test.mjs tests/contact-computation.test.mjs: PASS (9/9)
  - Shared regression command above: PASS (92/92, no skipped tests; 179.255854 seconds)
  - Current-source from-rest full cycles, loaded pelvic catalogue and browser: PENDING
CODE:
  > const rebuild = factoredRhoVersion !== rhoVersion || refreshFactor ||
  >   active.some((value, index) => value !== factoredActive[index]);
VALIDATION:
  REJECTED — score: 0.5, complete: false,
    missing: [current-source full cycles, independent displayed geometry, installed caches, browser image review, loaded pelvic catalogue]
    next_actions: [finish serial from-rest gates, inspect any saved failure, install only accepted candidates, capture and review browser stages, run loaded pelvic catalogue]
