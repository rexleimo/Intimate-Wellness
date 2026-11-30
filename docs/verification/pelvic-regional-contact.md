# Regional pelvic contact — verification in progress

Updated 2026-11-28. Overall effect remains **not accepted / complete: false**. The local application retains per-iteration wall candidate refresh and now adds the whole-wall material reserve, vaginal-vault drive cap, bounded hold/rebound settling, exact spatial query rejection and solved abdominal displacement colors described in [ADR 0012](../adr/0012-whole-wall-contact-preparation.md). Original M and transparent M strict Node cycles pass all 301 frames with full withdrawal/rebound. The transparent M actual browser cycle also passes its software/rendering checks at 88.6 mm with a visible 0.84 mm abdominal response. The full catalogue, original-M browser cycle, coupled bone separation, clinical calibration and user visual acceptance remain incomplete. Historical rejected results below are preserved and are not relabeled as passes.

## Preserved failures

| Evidence | Actual result |
| --- | --- |
| [final-v2](../evidence/pelvic-regional/final-v2/) | Browser interaction checks passed, but an independent probe found a 3.663 mm cervical overlap at 82 mm. Rejected contact result. |
| [surface-v4](../evidence/pelvic-regional/surface-v4/) | Transparent browser cycle passed. Original M stopped at 86.8 mm and failed withdrawal and rebound. Rejected trials had 4.5–5.1 mm contact residual; the material-only failure label was misleading. |
| [convergence-v8](../evidence/pelvic-regional/convergence-v8/) | Both browsers exceeded the 900-second preparation limit: original 63%, clear 40%. Catalogue run interrupted. |
| [query-perf-v9](../evidence/pelvic-regional/query-perf-v9/test-original-focus.txt) | Original group: 13/16 checks passed. L remained 90.75477 mm inside after withdrawal. Independent original/M mesh check failed at frame 63. The separate transparent M surface test passed after 1305 seconds. |
| [query-perf-v9 browser original](../evidence/pelvic-regional/query-perf-v9/browser-original.json) | Prepared in 660.125 seconds. Withdrawal, rebound, language, layout and disposal checks passed. Peak contact still reported numerical nonconvergence at 82.5 mm. Overall FAIL. |
| [query-perf-v9 browser clear](../evidence/pelvic-regional/query-perf-v9/browser-clear.json) | Preparation timed out after 900 seconds at 50%. Overall FAIL. |
| [joint-stabilized-v13 original](../evidence/pelvic-regional/joint-stabilized-v13/browser-original.json) / [clear](../evidence/pelvic-regional/joint-stabilized-v13/browser-clear.json) | Both actual browser checks exceeded 900 seconds, at 25% and 24% preparation. Three isolated cycles were interrupted after original M took 909 seconds to reach frame 81. None is a completed pass. |
| [joint-dual-v14 original](../evidence/pelvic-regional/joint-dual-v14/browser-original.json) | Actual browser preparation exceeded 900 seconds at 32%. Original M CLI diagnostic also found a numerical peak stop at 94.3186 mm. |

The saved v9 peak and cutaway images were actually read, as were the two user-supplied screenshots of the same 82.5 mm numerical pause. The upper wall folds around the prop; those images do not establish acceptable accommodation. Neither a later material-limit label nor successful withdrawal makes that peak a passed result.

## Current correction and its evidence

The [frame-63 reproduction](../evidence/pelvic-regional/wall-prefix/comparison.json) separated the solved inner wall from the displayed thickness. Inner contact residual was about 0.019 mm, while the old outer mesh penetrated by 0.956 mm. Radial thickness at the bend pointed into the prop. The wall now uses its deformed surface director, with the entrance director projected into the open rim plane. A recorded-state regression preserves every solved inner vertex and checks the complete displayed mesh against the original prop.

Correcting the display direction alone was insufficient. An isolated material-feasibility projection allowed M to advance, but its outer wall still penetrated by 2.029 mm. The current implementation therefore includes both displayed sheets and the open rim in reciprocal contact. The analytic transpose Jacobian includes the changing thickness normal, so an outer contact transfers both force and bending moment to the supporting inner sheet. The entrance projection preserves its fixed centroid and planar rim. The cervical closure retains its separate finite-face query.

Two replays using current production equations, with diagnostics added only to temporary copies, passed the previously failed single steps:

| Saved state and requested change | Attained travel | Wall gap | Cervical gap | Uterine gap |
| --- | --- | --- | --- | --- |
| Original M, frame 74, +1.25 mm | 83.7664 mm | −0.03178 mm | −0.000720 mm | +2.77803 mm |
| Original L, frame 191, −1 mm | 89.7555 mm | −0.03461 mm | +0.007751 mm | +0.006161 mm |

Both replays had no failure label, integrated exactly 1/48 s, preserved material bounds and had rod length residuals around 2×10⁻¹⁴. These are single-step results, not complete-cycle acceptance. The temporary 512-iteration joint-polishing candidate was **not** applied: production retains its existing iteration budgets and 48-step finishing loop.

Conservative whole-organ bounds now reject an organ region only when all its embedded samples are separated from every finite rod radius capsule. Loaded samples still receive release correction. The [24-state/240-call comparison](../evidence/pelvic-regional/wall-normal-v10/numerical-equivalence.json) matched every coordinate, contact multiplier, rod reaction multiplier and query result exactly against the archived baseline. Combined query time was 1.544 s versus 0.651 s in that run. This is not a complete browser preparation measurement.

## Historical wall-contact-v11 verification

Historical evidence directory: [wall-contact-v11](../evidence/pelvic-regional/wall-contact-v11/). Source fingerprints and the scripts that produced those reports remain archived there. There is no Git metadata; no historical Git diff is claimed.

- PASS — typecheck and production build. Existing build chunk-size warning remains.
- PASS — lint: zero errors; existing unused `aspect` warning at `app/scene.tsx:99`.
- PASS — regional checks: 15/15, including thickness virtual work by finite difference, force and bending-moment balance, reciprocal bulk transfer, affine solid binding and open entrance geometry.
- PASS — contact primitives: 11/11.
- PASS — wall/query subset: 7/7. These overlap the regional and primitive groups and are not counted twice.
- PASS — transparent M independent displayed-surface cycle: 686.25 seconds.
- PASS — transparent browser cycle: 892.407 seconds to prepare; original 135 mm length, zero bend, full withdrawal, wall/abdomen rebound, languages, mobile layout and resource disposal. This is a software check; entrance material limitation remains an uncalibrated model result.
- FAIL — original browser cycle: 850.125 seconds to prepare; peak advanced to 99.8 mm with a material-limit label, but rebound still left 91.0 mm inside. Wall and abdomen rebound failed. Peak, cutaway and abdominal 1×/5× images were read; these do not reverse the effect rejection.
- INTERRUPTED — original CLI group: stopped after the live accepted-state capture and controlled replay independently reproduced the 99.7694 mm withdrawal failure. Its exit code is one, and it is not counted as a completed catalogue run. Remaining M/L/S/XL and other-family acceptance is pending.
- PASS — fresh shared bowel, full-length, organ and translation regression: [75/75](../evidence/pelvic-regional/wall-contact-v11/shared-bowel-organ-regression.txt), 156.43 seconds. Historical results remain archived with their original versions.

That version's pelvic suite contained 63 checks. Grouped execution is not reported as a single `npm test` invocation.

The original abdominal readout was only 0.264 mm at 1×; 5× corresponds to about 1.32 mm of normal displacement. The saved pictures are not pixel-identical, but their small silhouette difference does not validate the geometry scale. The next browser validator additionally measures actual mesh positions at both scales. It has not been retroactively substituted for the validator that produced these reports.

An isolated bounded joint-projection candidate completed all 110 withdrawal/recovery frames from the saved 99.7694 mm state: zero final inside length, wall at rest and abdominal bulge about 3.9×10⁻¹⁰ m after exactly 110/48 s. It took 784.45 seconds and still had a transient numerical rejection near withdrawal frame 195. This improves that controlled reversal but remains a failed performance result; it is not installed in production. The separate base-phase transfer candidate completed transparent M in 399.97 seconds. Original M subsequently completed in 1175.87 seconds with full withdrawal, but its peak frame 80 reported numerical nonconvergence. That candidate is rejected and was not installed. No deeper target, material limit, contact tolerance or rod-length tolerance was changed.

## Current local candidate

`joint-dual-v14` retains the reciprocal outer-wall contact and limits the joint contact/material projection to the bounded stabilization attempt after the base elastic phase. Ordinary iterations retain the existing rod-only contact projection. The preceding version used joint material projection throughout and failed preparation performance. Details and limitations are in [ADR 0010](../adr/0010-pelvic-regional-contact.md). The lazy material coefficient kernel has passed [three 88-operation exact comparisons](../evidence/pelvic-regional/joint-material-v12/README.md). The eager full-cycle attempts were interrupted for performance and are not counted as passes.

The saved original M and L withdrawal probes passed with the preceding combined candidate, retaining 1/48 s elapsed time, original profile geometry, strict material bounds and independent displayed-surface checks. Original M required 5, 7 and 20 stabilization sweeps across its three substeps; original L required 3, 4 and 2. Limiting joint projection to stabilization passed those probes in 5.09 and 4.60 seconds, with M using 7/27/36 sweeps and L using 4/5/6. These are still controlled single-frame replays.

At the frozen v14 source, typecheck, build, 15 primitive checks and 15 regional checks passed. Lint had zero errors and the existing `aspect` warning. That suite had 67 checks. The transparent M browser software checks returned PASS after 612.203 seconds: original 135 mm length, zero bend, full withdrawal, wall/abdomen rebound, both languages, phone layout, resource disposal and actual abdominal mesh scaling. Its 323 abdominal vertices moved by at most 0.09636 mm at 1× and 0.48183 mm at 5×, with component scaling error 0.000119 mm. The scalar bulge readout measures a different displacement component and was 0.04 mm.

All five saved transparent images were actually read. The user then supplied the same peak, cutaway, abdominal 1×/5× and Chinese mobile images. The model stops near the entrance at 30.5 mm, before demonstrating loaded forniceal accommodation; the abdominal silhouette difference is almost imperceptible. The mesh scaling check does not establish a meaningful or calibrated biological response. These images do **not** pass effect acceptance. Source and evidence remain in [joint-dual-v14](../evidence/pelvic-regional/joint-dual-v14/). The original browser check failed its preparation limit, and the full catalogue remains incomplete. The older verification statuses above refer to `wall-contact-v11` and must not be relabeled as passes for this candidate.

An owned-process diagnostic captured original M at frame 85. Peak frame 77 stopped at 94.3186 mm with `limit: "solver"`; frames 77–84 retained that numerical failure label. The accepted state had about 0.040 mm contact residual and wall strain within the existing bound. Those accepted-state values do not describe the rejected trial. The accepted pre-trial state is retained for an exact replay of the failure. A 10-second CPU sample found most sampled work in embedded surface queries and ordinary contact iterations, rather than the joint material kernel. This is diagnostic evidence, not a full-cycle performance result.

## Isolated temporal refinement investigation

A replay of that saved state requested another 1.25 mm over exactly 1/48 s. Unchanged v14 equations accepted only 0.8333 mm, then rejected a trial with roughly 10–13 mm wall residual; the replay took 30.00 seconds. Fixed half-sized time substeps accepted the entire command in 7.08 seconds, with wall gap −0.02984 mm. The saved v11 M withdrawal state also accepted −1 mm in 5.68 seconds, with wall gap −0.03401 mm. Neither changes the target, wall material references, strain bounds or contact acceptance.

An isolated candidate tries two half-sized time substeps only after failed base-phase stabilization. It restores the pre-trial state before retrying and retains the complete interval's physical duration. If either refined half-step fails the unchanged acceptance check, it restores again and runs the original full-iteration path. A successful refined solve retains its actual time step for converting multipliers to forces; the enclosing schedule uses the original interval duration. That candidate passed the 1.25 mm replay in 9.09 seconds, with wall gap −0.03679 mm. Its original M cycle subsequently reached a numerical peak stop at frame 83 and 114.1478 mm. A frame-198 diagnostic confirmed that rejection persisted through frame 190 and recurred during withdrawal at frame 193, although later withdrawal frames resumed motion. This candidate is rejected regardless of whether its final withdrawal succeeds. It has not replaced the current page. Controlled replay reports and diagnostic snapshots are in [temporal-refinement-v15](../evidence/pelvic-regional/temporal-refinement-v15/controlled-replays.json).

The [complete v15 cycle](../evidence/pelvic-regional/temporal-refinement-v15/cycle-summary.json) subsequently finished all 301 frames in 814.432 seconds. It retained exactly 301/48 s of simulated time, zero final inside length, restored wall geometry and accepted contact residuals. Worst sampled displayed gaps were −0.04615 mm for the wall, −0.00504 mm for the cervix and −0.000725 mm for the uterus. Its peak remained a numerical failure, so the runner exited with `AssertionError: peak contact must not be a numerical failure`. The complete withdrawal does not reverse the rejected peak result.

A separate isolated run subdivides moving intervals by both time (at most 1/240 s) and travel (at most 0.5 mm), retaining the same clipped frame target and complete physical duration. The existing feed-rate bound implies at most eight substeps for the default 1/48 s frame; it cannot shrink time indefinitely to catch up with an increasingly distant requested target. Its source is frozen in [travel-resolved-v16](../evidence/pelvic-regional/travel-resolved-v16/candidate-manifest.json). Its [complete original M result](../evidence/pelvic-regional/travel-resolved-v16/cycle-summary.json) is **FAIL**: 301 frames took 1450.715 seconds, including independent displayed-surface checks; the timeline alone took 1432.000 seconds. Peak frame 98 reached 165.8537 mm and reported the retained material-domain bound rather than numerical failure. Withdrawal frames 191, 192, 193 and 197 still reported numerical nonconvergence.

The v16 final state did withdraw completely and return the wall to rest, with total simulated time 301/48 s. Accepted wall strain and contact residuals remained within their existing limits. Worst sampled displayed gaps were −0.07985 mm for the wall, −0.01382 mm for the cervix and +2.73494 mm for the uterus. Those successes do not erase the four rejected withdrawal frames or the failed preparation time. The candidate has not replaced the current page.

The isolated cycle runner checked only the peak for a numerical failure, so it exited zero despite those four withdrawal failures. Its original source and output remain archived unchanged. The catalogue assertion now rejects any `limit === 'solver'` frame, and a strict report verifier independently returns exit code one for v16's four numerical frames and preparation time. This closes a software acceptance gap; it does not modify solver behavior or reclassify a rejection as a pass. The saved peak state is being replayed to diagnose the initial withdrawal failure without repeating the complete loading run.

The [bounded-nearest query experiment](../evidence/pelvic-regional/bounded-query-v17/README.md) matched 480 paired query calls exactly, including loaded corrections, but took 2.670 seconds against the existing 1.638 seconds in that comparison. It is rejected and was not installed. No deeper target, material limit or physiological interpretation follows from any of these numerical experiments.

## Independent bone and frozen-state checks

The five v16 diagnostic images were actually read, and the user supplied the same views. They show an angular, prism-like upper wall; neither those pictures nor the greater attained travel passes shape or surrounding-tissue acceptance. These are saved-state pictures in the actual viewport, not a new browser loading/withdrawal cycle.

An independent [bone surface check](../evidence/pelvic-regional/travel-resolved-v16/bone-overlap-surfaces.json) tests displayed vertices, unique edge midpoints and face centers against closed pubic and sacral meshes. The pubic bone contains 23 vaginal samples: four vertices, 11 edge midpoints and eight face centers, with maximum depth 0.60916 mm. The sacrum contains two vaginal samples: one edge midpoint and one face center, with maximum depth 0.64101 mm. All negative classifications were independently confirmed by odd/even ray intersections in three directions. Cervical and uterine samples did not overlap either bone in this saved-state sampling. A vertex-only test misses the sacral intersection; none of these sampled checks proves continuous separation of every triangle.

The isolated Rapier query uses the existing `@dimforge/rapier3d-compat@0.21.0` dependency and oriented bone triangle meshes. Its [3,212 independent distance comparisons](../evidence/pelvic-regional/diagnostic-projections-v20/isolated/nswt-bone-query-check.json) agree within 4.98×10⁻⁸ m. Query classification, normals and disposal passed, but query correctness alone does not supply coupled collision response. The candidate constrains displayed wall sheets and the entrance; cervical/uterine-to-bone, prop-to-bone and mutual-organ collision remain incomplete. The application still lacks these bone constraints. Greater travel in v16 includes bone penetration and is therefore inadmissible evidence for accommodation.

Two actual holds of the saved v16 peak reconstructed a motionless state: positions equal previous positions exactly, with no residual incoming velocity. The [stationary replay](../evidence/pelvic-regional/diagnostic-projections-v20/isolated/nswt-v16-replay-v16-debug-settle.json) still rejects the first requested withdrawal from 165.85375 to 165.63607 mm. This isolates a coupled numerical failure from the original captured state's approximately 0.440 mm previous-position difference. Returned frame residuals after rollback describe the retained old state; they must not be reported as successful residuals of a rejected bone or withdrawal trial.

## Retained force time step

`PelvicElasticSystem.constraintForce(lambda)` converts retained multipliers using `previousStep`, the time step that generated them. Wall, finite-face and embedded contact, root reaction, pressure and vault load use this conversion. A pending schedule may change its next time step after restoring an earlier accepted state; that schedule must not rescale old reactions.

The [saved-state regression](../evidence/pelvic-regional/force-clock-v19/nswt-force-clock-check.json) halves a pending time step without accepting a new mechanical state. The old vault-load conversion changed from 14.5694 to 58.2776 in model units; the correction retains 103.6045 at both pending steps, using the stored 1/384 s multiplier step. Pose and every displayed organ coordinate are identical. These are uncalibrated model reactions, not measured human forces. A permanent two-time-step spring regression also checks force against the implicit elastic reaction and mass acceleration. This correction changes load reporting, not accepted travel, tissue shape or collision acceptance.

## Rejected coupled projection investigations

[diagnostic-projections-v20](../evidence/pelvic-regional/diagnostic-projections-v20/README.md) preserves 89 source, state, report and process-log artifacts with hashes. Elastic-correction capping, contact-multiplier release, sequential bone contact, batch projection and incremental-energy candidates all failed the stationary withdrawal replay. None is installed.

The batch projection and bone/batch version take 118.184 and 175.479 seconds respectively and both retain the initial command with `limit: "solver"`. A telemetry-only [direct trial](../evidence/pelvic-regional/diagnostic-projections-v20/isolated/nswt-direct-trial-batch-diagnostic.json) separates the failures. Before the first batch projection, the existing elastic/contact alternation has already grown wall residual to 12.1553 mm. Even before scaling, 1,024 linear sweeps retain 7.00753 mm residual and propose a maximum node displacement of 514.541 mm. The existing 0.5 mm node cap scales this by 0.000971740; actual wall error becomes 12.14385 mm. Material, planar and rod repairs then increase it to 12.16398 mm. Thus the linear subsystem is not solved, the capped correction cannot repair that state, and separate repairs can damage contact. This does not prove a physiological impossibility or justify relaxing a tolerance.

The incremental-energy candidate combines the existing elastic potential, mass prediction and contact constraints. Four analytic spring/contact/momentum checks pass. Nevertheless, the material-constrained replay takes 504.570 seconds and rejects a trial with 0.59964 mm wall residual; its nonlinear iteration still requests millimetres of additional movement. A separate diagnostic retaining material bounds only as a final rejection guard takes 436.053 seconds and reaches strain ratio 1.90607 in the rejected trial. That is not an admissible alternative. Both return the unchanged saved command after rollback.

A fresh energy/bone run from rest fails at frame 47 after 45.833 seconds, attaining only 12.31076 mm before its numerical rejection. The rejected substep has a converged linear solve, but after 48 outer iterations still requests 16.825 µm of additional movement against the retained 1 µm equilibrium test. Later successful held-state iterations do not erase that failed loading substep. This is a prefix diagnostic, not a complete cycle. Replacing the failure label, removing material bounds or increasing the requested target is not a remedy.

## Anatomical reference binding and current limited checks

Previously the golden cervical reference and os/fundus markers copied the displacement of the nearest display vertex. This does not preserve the location of an interior reference point when its solid rotates. `landmark-binding-v21` now embeds these points in the same tetrahedral coordinates as the cervical/uterine surfaces. The three forniceal markers use their exact shared crown vertices; the entry remains at its defined location. Frames carry `pelvicLandmarks` in atlas marker order and `cervicalReference` in non-vaginal station order; worker transfer and cache byte accounting include both arrays.

The [read-only comparison](../evidence/pelvic-regional/landmark-binding-v21/nswt-landmark-preview-check.json) preserves positions, previous positions, multipliers and clock, and matches the earlier force-corrected pose, surface meshes, field, abdominal coordinates and loads exactly. In this rejected saved state the old nearest-vertex method misplaced the external os by 0.790 mm, internal os by 1.145 mm and fundus by 3.429 mm relative to their solid bindings. These are display-reference errors, not extra organ movement.

The [actual viewport smoke check](../evidence/pelvic-regional/landmark-binding-v21/viewport-reference-check.json) verifies all seven marker positions and all 35 cervical-reference points exactly in desktop English and 390-pixel mobile Chinese. All 90 observed geometry/material/texture resources dispose, canvas count returns to zero, and renderer geometry/texture memory returns to zero. Both saved images were actually read and the user supplied them again: upper-wall prism/corner artifacts and abnormal organ configuration remain visibly unacceptable. Correct reference following does not repair those shapes. No new complete browser cycle is claimed.

The [current source snapshot](../evidence/pelvic-regional/landmark-binding-v21/reviewed-files.json) contains 36 files. Typecheck, build, lint, 15 primitive checks and 16 regional checks pass; lint retains the pre-existing unused `aspect` warning and the build retains its existing large-chunk warning. The suite now contains 69 checks. Grouped checks, the earlier force-clock group and the saved-state viewport smoke are not a full `npm test` or catalogue pass. The structural graph did not index these targets and Git metadata are absent; its zero affected-node result is not evidence of isolation. Targeted imports, transfer/cache consumers and regressions were inspected directly.

## Current candidate v23: wall candidate refresh

`contact-guard-v23` removes the eight-iteration stale wall candidate set. Every ordinary iteration applies a conservative capsule broadphase to all wall samples; only nearby samples, or positive-multiplier samples requiring release, evaluate the displayed director and exact projected finite-segment query. Segments whose axial projection lies outside the finite segment are excluded, preventing internal bend endpoints from creating radial hits outside the capsule broadphase. The broadphase uses the weighted inner point plus a proved thickness bound and the unchanged 2 mm halo; inner and outer copies share one rejection result using the maximum wall bound. All unique candidates are detected before any contact correction moves nodes, then reused for the solve phase. `pelvicSegmentRadii` includes endpoint and interior profile-ring maxima and is shared with embedded contact. Embedded exhaustive refresh remains every eight iterations.

Typecheck, build and lint pass; lint retains the pre-existing `aspect` warning and build retains the large-chunk warning. Primitive checks pass 18/18, regional checks pass 19/19 and the shared bowel/organ/streaming/native regression passes 89/89. The strict transparent M cycle passes all 301 frames in 656.27 s: no numerical failure or first-contact boundary latch, maximum model advance 88.6153 mm, full withdrawal, wall/abdominal rebound, original rigid geometry and sampled displayed wall/cervix/uterus separation. Original M reached frame 121 without a limit but was stopped at 308.97 s before completing the flexible cycle. A wall/bone projection candidate was attempted but regressed to `limit: "solver"` at frame 87 in a from-rest transparent M prefix; it was reverted and is not installed ([ADR 0012](../adr/0012-pelvic-wall-bone-contact.md)). The actual saved-peak viewport images were read and remain unaccepted. The independent bone surface check finds 43 vaginal samples inside pubis, maximum depth 0.63627 mm; sacrum, cervix and uterus are clear. The actual browser Worker stops at its existing 2 s/frame and 15 s total computation budget. These results leave bone separation, visual shape, browser performance and effect acceptance unresolved. The strict cycle runner and evidence manifest are under [`contact-guard-v23`](../evidence/pelvic-regional/contact-guard-v23/).

## Current candidate: whole-wall reserve and bounded preparation

[ADR 0012](../adr/0012-whole-wall-contact-preparation.md) replaces the lower local-only material reference with the whole-wall side-area equivalent (81.5671 mm), caps prescribed uterine travel at the vaginal vault reference, and retains the established feed curve. Rigid contact uses full unilateral correction; flexible contact retains 0.65 relaxation. Valid holds settle after 0.25 s and sub-0.01 mm withdrawal residuals snap to exact rest. The pelvic Worker guard is 60 s/frame and 900 s/run.

The embedded query uses sample-local exact nearest-segment seeds and a contiguous AABB tree over rest coordinates. A 36,395-sample, 120-call local comparison returned identical results and took 3.049 s exhaustive versus 0.889 s with the tree. This is a query microbenchmark, not a complete-cycle measurement.

| Representative | Frames | Maximum model advance | Contact residual | Result | Time |
| --- | ---: | ---: | ---: | --- | ---: |
| Transparent M, strict Node cycle | 301/301 | 88.6153 mm | ≤ 0.0450 mm | PASS, full withdrawal/rest, sampled displayed surfaces within threshold | 388.72 s |
| Original M, strict Node cycle | 301/301 | 88.6153 mm | ≤ 0.0499 mm | PASS, full withdrawal/rest, sampled displayed surfaces within threshold | 287.90 s |
| Transparent M, actual browser | 301/301 | 88.6 mm | accepted timeline | PASS, bilingual/mobile/disposal/rebound | 644.61 s preparation |

The transparent browser recorded a 0.84 mm abdominal bulge and 1.403 mm maximum actual abdominal mesh displacement at 1×; 5× component scaling error was 1.19×10⁻⁷ m. The automatic color scale and numeric peak readout use that solved field without changing geometry or millimetre values. All saved peak, side, cutaway, abdominal 1×/5× and Chinese mobile images were read. They demonstrate loaded fornix contact rather than the former 30.5 mm entrance stop, but they are not clinical validation or user effect acceptance.

Typecheck, build, direct oxlint, 15 primitive, 18 regional, 27 shared contact, 5 organ, 3 streaming, 5 native, 6 computation-budget and 15 incremental-loading browser checks pass. Lint retains the existing `aspect` warning; build retains the existing large-chunk warning. The complete 24-profile pelvic catalogue and original-M browser cycle were not run. Evidence is under [whole-wall-v22](../evidence/pelvic-regional/whole-wall-v22/).

## Scope and reproduction

All 24 profiles retain their original dimensions and images. Rigid profiles retain original length and orientation. Accepted contact residual remains 0.0001 m, relative rod segment-length residual remains 0.001, and wall/cervical/uterine material bounds remain 1.2/0.8/0.6. No tissue target is derived from insertion depth or animation progress. A model stop is not a human capacity or safety threshold.

```text
npm run check
npm run lint
npm run build
node --experimental-transform-types --test tests/pelvic-study.test.mjs tests/organ-study.test.mjs tests/contact-mechanics.test.mjs
python docs/evidence/pelvic-regional/joint-dual-v14/nswt-regional-tests.py primitive reproduction-v14
python docs/evidence/pelvic-regional/joint-dual-v14/nswt-regional-tests.py regional reproduction-v14
python docs/evidence/pelvic-regional/joint-dual-v14/nswt-regional-catalogue.py reproduction-v14
python docs/evidence/pelvic-regional/joint-dual-v14/nswt-regional-ui.py original reproduction-v14
python docs/evidence/pelvic-regional/joint-dual-v14/nswt-regional-ui.py clear reproduction-v14
python docs/evidence/pelvic-regional/landmark-binding-v21/nswt-regional-tests.py regional reproduction-v21
python docs/evidence/pelvic-regional/landmark-binding-v21/nswt-regional-tests.py primitive reproduction-v21
python docs/evidence/pelvic-regional/contact-guard-v23/nswt-regional-tests.py primitive contact-guard-v23
python docs/evidence/pelvic-regional/contact-guard-v23/nswt-regional-tests.py regional contact-guard-v23
node --experimental-transform-types docs/evidence/pelvic-regional/contact-guard-v23/nswt-contact-cycle.mjs clear M docs/evidence/pelvic-regional/contact-guard-v23/cycle-clear-M.json
python docs/evidence/pelvic-regional/landmark-binding-v21/nswt-regional-ui.py clear contact-guard-v23
python docs/evidence/pelvic-regional/landmark-binding-v21/nswt-regional-tests.py force-clock reproduction-v21
```

Contact sampling, normal-offset wall thickness and coarse support/solid cages remain approximations. They do not guarantee continuous collision detection or resolve every tissue layer and mutual-organ contact. Matching human three-dimensional loading data are still unavailable. Quantitative calibration and actual visual acceptance remain distinct from software checks.

## Verdict

**NOT ACCEPTED / complete: false.** The current candidate passes original M and transparent M strict numerical cycles and the transparent M actual browser cycle. Original M/L browser coverage, the full 24-profile catalogue, coupled bone separation, credible upper-wall/organ geometry, clinical calibration and user visual acceptance remain unresolved. Historical rejected trials remain rejected. All changes are local; version remains 0.1.0 and nothing has been committed, pushed or deployed.
