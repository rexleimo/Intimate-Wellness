# Rejected stationary-withdrawal investigations

Status: **REJECTED / complete: false**. No candidate in this directory replaced the application solver. Files in `isolated/` are frozen diagnostic sources and outputs; TypeScript is stored as `.ts.txt` so historical copies do not enter application typechecking. [artifact-manifest.json](artifact-manifest.json) records 89 hashes. The code imports application modules by absolute path; reproduce in an isolated copy after restoring the matching source snapshot, not by loading historical TypeScript as production code.

The input is `isolated/nswt-v16-stationary-peak.json`, reconstructed with two real holds so positions equal previous positions exactly. The source peak already contains independently confirmed bone intersections and must not be an admissible initial state for validating a new bone model. The requested frame withdraws from 0.16585374854227408 to 0.16563606570400002 m over exactly 1/48 s. Every completed stationary replay retained the original command and rejected the attempted motion. Post-rollback output gaps describe the retained old state, not successful new constraints.

| Candidate | Replay duration | Result |
| --- | ---: | --- |
| Elastic correction cap | about 97.9 s | No withdrawal; material failure remains. |
| Contact-multiplier release | about 114.9 s | No withdrawal; numerical failure. |
| Sequential wall/bone contact | about 132.0 s | No withdrawal; numerical failure, independent bone residual remains. |
| Batch contact/material/rod/plane projection | 118.184 s | No withdrawal; numerical failure. |
| Batch with wall/bone contact | 175.479 s | No withdrawal; numerical failure. |
| Incremental energy with material constraints | 504.570 s | No withdrawal; first rejected trial has 0.59964 mm wall error. |
| Incremental energy with final material guard only | 436.053 s | No withdrawal; first rejected trial has material strain ratio 1.90607. |

See `isolated/nswt-projection-summary.json` for the exact report values and separate trial/retained-state fields. Four analytic checks in `nswt-elastic-energy-check.json` and five projection checks in `nswt-coupled-projection-check.json` do not override these real-state failures.

Telemetry-only `nswt-direct-trial-batch-diagnostic.json` reproduces the first batch trial without repeating its three remaining held-frame retries. It confirms both linear and nonlinear problems: initial wall error 12.15531 mm, unscaled residual 7.00753 mm after 1,024 sweeps, proposed maximum node movement 514.54077 mm, applied fraction 0.0009717403. Wall error after applying the capped batch step is 12.14385 mm, then 12.16398 mm after separate material/plane/rod repair. Final resumed elastic iterations still fail. The candidate's original `linearResidual` was measured after scaling; the added `unscaledResidual` prevents mistaking a capped correction for an internally converged solve.

A new `energy-bone-guard` prefix starts from rest and stops at frame 47, about 45.833 s into computation, with only 12.31076 mm attained and `limit: "solver"`. Its rejected substep completes 48 nonlinear iterations with a 16.825 µm proposed movement, exceeding its 1 µm equilibrium criterion even though its linear solve converges. The saved trace also includes a later successful hold: its final converged row must not be mistaken for acceptance of the rejected moving substep. No full energy/bone cycle was run or passed.

`bone-overlap-surfaces.json` checks displayed vertices, unique edge midpoints and face centers at the rejected v16 state. Pubis: 4 vertices + 11 edge midpoints + 8 face centers inside, maximum 0.60916 mm. Sacrum: 1 edge midpoint + 1 face center inside, maximum 0.64101 mm. All negative classifications were confirmed with three independent ray directions. Query correctness is independently tested in `nswt-bone-query-check.json`; complete reciprocal collision response is still missing.

Next numerical work must prevent ordinary iterations from creating large penetrations, solve a consistent local contact/material/rod subsystem and use an explicit nonlinear acceptance step. Preserve contact tolerance 0.0001 m, rod relative length tolerance 0.001, original material boundaries, original dimensions and complete elapsed time. Begin a new bone-model validation from rest; never count the already-penetrating saved peak as a valid starting configuration. Full M/L, all 24 profiles and actual browser animation remain pending.
