# Contact calculation stall audit

Date: 2026-11-28. Scope: investigate reported waiting around 60–70%, distinguish frame progress from computation, and stop numerical failures explicitly. A responsive, valid full-cycle replacement is still incomplete.

## Findings

The uterus contact page runs `contact-simulation.worker.ts` → `solveContactTimeline` → `createPelvicContactSolver`. That path uses TypeScript. The experimental `pelvic-wasm-experiment.ts` is not imported by the production worker. Having Rapier installed did not migrate this simulation to WebAssembly.

Calculation progress comes from completed output states divided by 301; animation progress comes from the selected frame divided by 300. Neither is a time estimate. The schedule holds at frames 160–190 and begins withdrawal at frame 191, about 63.7% animation progress. While preparation continues, playback waits when it reaches the last completed state. This explains how a stalled solve can also appear as a stalled animation.

The main pelvic iteration loop has a finite limit: 2,560 iterations per flexible-prop substep, 5,120 for a rigid prop. Each output interval normally contains three substeps. Contact passes traverse wall and embedded organ samples, solve rod response and refresh geometry. Failed trials can restore the preceding state and perform an additional hold solve. The loop is bounded by counts, but that bound does not make its cost suitable for interactive use. It previously had no wall-clock budget, and a numerical failure could still become another timeline frame followed by more work.

## Fresh measured replay

Current equations were instrumented in temporary module copies, with replacement sites checked explicitly. A saved original-M frame-85 state was restored only after particle and constraint-array sizes matched. This is a controlled loaded-state replay, not a capture of the user's exact live 60–70% frame or a complete-cycle timing. The unbounded diagnostic was interrupted after five seconds, so no success or final convergence is inferred.

| Request from the saved state | Actual time before diagnostic interruption | Ordinary iterations | Embedded sample visits | Intermediate wall penetration |
| --- | ---: | ---: | ---: | ---: |
| Hold, zero commanded travel | 5.006 s | 399 | 4,841,584 | 11.892 mm |
| Withdraw 1 mm | 5.014 s | 338 | 4,341,594 | 9.268 mm |

Wall contact visits were 855,777 and 747,341 respectively. These are real counters incremented inside the current numerical loops. Their nonzero values establish computation; they do not establish useful convergence or a credible physical result. Intermediate gaps belong to the interrupted trial, not an accepted displayed state. Raw evidence: [original replay](contact-stall-audit.json).

## Failure-handling change

The interactive pelvic Worker now supplies a computation control with a two-second per-frame budget and a 15-second total budget. Checkpoints run inside ordinary iterations, contact passes, stabilization, finishing and hold loops. Checks are cooperative; a currently executing primitive finishes before the next checkpoint observes its deadline. These budgets are explicit failure policy, not an assertion that the full simulation now finishes within 15 seconds.

`limit === 'solver'` is rejected before the state is appended to the timeline or published as progress. Material, force and anatomical-boundary stops retain their separate meanings. Timeout and nonconvergence carry structured reason codes. The hook terminates the failed Worker, does not cache its partial timeline as a complete result, and the page stops playback and displays a translated explanation.

With the guard enabled, the same loaded-state hold stopped after 2.009 seconds and the withdrawal after 2.010 seconds, both with `step-timeout`. They did not return a successful frame. Raw evidence: [bounded replay](contact-stall-audit-bounded.json). This measures failure containment, not a numerical speedup.

A real headless browser opened `http://127.0.0.1:3016/#uterus-study`. Its alert displayed “Simulation calculation failed.” and “Contact calculation exceeded its time budget. This simulation has stopped.” The transport showed “Play” and a Retry button was available. The actual alert was captured and read: [browser image](contact-stall-browser.png). The owned audit browser was closed afterward. This verifies the live failure path, not successful loaded playback, all-profile compatibility or a complete browser cycle.

## Verification verdict

VERDICT:
retry_budget: 3 remaining: 2

FILES_REVIEWED:

- `app/contact-computation.ts` (added): clock budgets, persistent failure and numerical acceptance policy.
- `app/pelvic-contact-solver.ts`, ordinary contact/iteration/stabilization/hold/step paths (changed): optional checkpoints; reference equations and numerical tolerances retained.
- `app/contact-mechanics.ts`, solver factory and timeline loop (changed): computation control, reject before publication.
- `app/contact-simulation.worker.ts` (changed): interactive pelvic policy and structured failure replies.
- `app/use-contact-simulation.ts` (changed): preserve failure reason, terminate Worker and exclude failed jobs from completed-result cache.
- `app/contact-study.tsx` (changed): stop playback on error and show the failure reason.
- `app/contact-i18n.ts` (changed): English translations for timeout and nonconvergence.
- `tests/contact-computation.test.mjs` (added), `tests/helpers/contact-worker.mjs` and `package.json` (changed): deterministic clocks, actual Worker failure and test/lint coverage.

CHECKS:

- PASS — `npm run check`.
- PASS — `npm run lint`: zero errors; existing unused `aspect` warning in `app/scene.tsx` remains.
- PASS — `npm run build`: existing large-chunk warnings remain.
- PASS — `node --experimental-transform-types --test tests/contact-computation.test.mjs tests/contact-streaming.test.mjs tests/pelvic-wasm.test.mjs`: 14/14. Includes an interrupt inside actual pelvic iteration work, persistent timeout, total budget, physical-versus-numerical stop handling, reject-before-publication, real Worker error metadata, streaming retention and native experiment validation.
- PASS — real browser error text and paused transport observed; screenshot read.
- PASS — current loaded-state diagnostic establishes repeated work; guarded replay stops explicitly around two seconds.
- NOT RUN — full reference contact catalogue and successful full browser cycle. Prior full contact test exceeded a 30-second command budget. No new physical/performance acceptance is claimed.
- UNAVAILABLE — structural graph targets are unindexed and workspace has no Git metadata. Targeted source/import review used; no zero-risk graph conclusion claimed.

CODE:

> const frame = solver.step(requested);
> control?.acceptFrame(frame);

The acceptance call precedes appending/publishing the frame. `ContactComputationError` aborts the job rather than turning a rejected solve into completed progress.

VALIDATION:

REJECTED — score: 0.0, complete: false,

missing:

- A validated, fast coupled contact solver supporting all original-sized props through loading, holding, reversal, withdrawal and rebound.
- A successful production Rust/WASM migration and measured whole-cycle performance.
- Successful full-cycle geometry/material/force checks and browser acceptance.

next_actions:

- Replace or repair the coupled contact formulation; retain independent surface, material and rod-length checks.
- Establish whole-cycle correctness and latency before enabling a native production backend.
- Verify all original-sized profiles and actual browser cycles after the numerical replacement passes its gates.
