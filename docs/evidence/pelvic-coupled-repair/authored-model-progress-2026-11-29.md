# Authored-model implementation and evidence

Status: **NOT ACCEPTED for the requested full loading behavior**.

Latest completed attempt: `c7a5b7a5116e` fails at the material-strain limit at 1.21878125 s, after 140.273431 mm accepted advance. Last accepted request is 141.186542 mm, entered centerline length 140.095713 mm, remainder 79.904287 mm. Element 2196 crosses maximum principal stretch 2.2 while retaining positive volume. Saved trajectory and exact accepted/rejected endpoints have no independent boundary intersections. Whole/cutaway inspection shows substantial elongation: maximum wall/cervix/uterus motion 53.954/42.074/23.166 mm, one wall material meridian length ratio 1.679. Anatomical attachments, neighboring organs and bone support remain absent. The run has no allocation exception, native warning or source drift; it does not establish the historical allocation cause. Hold/withdrawal/recovery are not reached and no new full run is active. A separate Gent reference passes six mathematical tests and three shear-specimen release checks, but no parameter is selected and no scene uses it. Details: the snapshot's `STRAIN-DIAGNOSIS.md` and the independent model's `MATERIAL-CANDIDATE.md`.

The following continuation entries are historical; their pending/running descriptions refer to the time of those entries.

Current continuation: `260b2ec28714` reached 109.584801 mm accepted advance at 1.048 s, then stopped on `MemoryError: bad allocation`. Request was 110.164650 mm, entered centerline length 109.427919 mm, remainder 110.572081 mm and maximum tissue displacement 23.773251 mm. All regularly saved states and the exact accepted endpoint independently pass intersection checks; whole/cutaway views were inspected. The nominally rejected endpoint is an exact copy of accepted geometry, caused by the old exception reporter. A new regression verifies correct evidence handling for native exceptions. Local reconstruction passes 32 small steps, but does not establish restart or full loading. Windows reports recent commit-memory exhaustion; the throwing operation remains unidentified. New from-rest `c7a5b7a5116e` retains the same physics and adds stage/memory/traceback records. Full protocol and remaining anatomy/convergence gates remain pending.

Latest continuation: adaptive `19b77892fe03` failed at 0.87696875 s with four independently confirmed tissue/prop intersections. Last accepted at 0.8769375 s: request 78.785043 mm, advance 78.394068 mm, entered centerline length 78.385300 mm, remainder 141.614700 mm, maximum tissue displacement 4.137148 mm. All regular trajectory frames and the precise accepted endpoint are independently clear; exact accepted/rejected whole and cutaway renders were inspected. The detected crossing edge was discarded by SOFA's spatial contact merging. A native response retaining distinct features passes that local step with 306 rather than 300 constraint rows, unchanged physical/acceptance parameters and a clear independent audit. Native impact/release and rollback regressions plus a full plane-contact cycle pass. New from-rest full attempt `frozen-sofa-260b2ec28714` remains pending. Neighboring anatomy, convergence, other specifications and page integration remain unaccepted.

Earlier adaptive evidence: `ef3c8de13c18` failed at 0.549 s with four intersections. Its accepted advance was 24.091293 mm. A local 32-step diagnostic at 31.25 microseconds passes with original physics; actual rejected-trial rollback and clean substep branches agree within 4.3e-11 m. Every scene node must receive timestep changes. That earlier issue still requires adaptive stepping; retaining contact features alone does not fix the 1 ms proposal.

Objective-viscosity continuation: fine/coarse/half-step force-release cycles complete, with independent geometry checks; see `models/pelvic-independent/output/frozen-sofa-54d270a9347a/VERIFICATION.md`. The half-step tissue run has zero measured contact multipliers, so it is not loaded self-contact validation. A separate plane cycle has positive multipliers and releases naturally. The independent SOFA original-S implementation now exists, with two native rod behavior tests passing and a frozen full-resolution attempt launched in `frozen-sofa-8be83bcdd5bb`. Launch is not acceptance. The page remains closed.

The shallow-tree `8be83bcdd5bb` attempt was subsequently interrupted for diagnosed collision traversal cost. Candidate `frozen-sofa-f9a286d11733` uses native BVH depth 18 and all standard self-collision models, with unchanged geometry/physics limits. It stopped at 0.506 s on a conservative IPC query; its final accepted state at 0.505 s has request 18.382839 mm, advance/entered centerline length 18.107334 mm and remaining length 201.892666 mm. Native warnings and source drift were absent. The full target remains 228 mm, and hold/withdrawal/recovery were not reached.

Independent Blender and IPC endpoint audits found no intersections, including the rejected state. The retained 0.500–0.506 s chord triggers eight conservative queries, all with geometric separation lower bounds above 12.7 micrometres; IPC 1.6.1's default strategy adds effective separation up to 100 micrometres. This chord passes bounded subdivision using unchanged default CCD parameters on every subsegment. Regression tests continue rejecting tunneling and final contact. Current from-rest attempt `frozen-sofa-ef3c8de13c18` adds this complete-subsegment check and exact accepted/rejected failure-state retention. The separate full plane cycle passes, with maximum coordinate difference 1.72e-33 m from the preceding plane trajectory. Original-S completion remains pending; the page remains closed.

Latest independent SOFA evidence: `models/pelvic-independent/output/frozen-sofa-3cf10f3a2861/VERIFICATION.md` completes the four corrected-damping force/release comparisons and audits. `models/pelvic-independent/output/frozen-sofa-3f87dff38d5e/VERIFICATION.md` records the contact timestep fix, native objective-viscosity candidate and two complete 0.1 N plane-contact/release/recovery cycles. These are separate from original-S loading, which remains failed/unaccepted. No page integration is approved by these results.

## Current correction: old route stopped

The user rejected continued rebuilding inside the previous model/solver. The remaining sections describe historical changes only.

- Old original-S complete-cycle attempt failed at frame 72 (`step-timeout`): accepted advance 56.151249 mm, inside 56.149989 mm, outside 163.850011 mm. `original-S-300-1795926848685.json` is failure evidence.
- Independent loaded BVH review found 68 vaginal self-intersections at frame 60 and 772 at frame 71, and 204 cross-organ cervical/vaginal intersections at rest. See `original-S-300-1795926848685-triangles.json`.
- The unverified seven-file full-volume integration was reverted; a regenerated rollback patch is empty. The standalone volume generator moved to `models/pelvic-independent/geometry.ts` and uses its own dimensions, math and wall geometry.
- The independent fine model has 1,778 nodes and 5,256 tetrahedra. Static connectedness, oriented boundary, positive volume and combined-organ triangle checks passed. Blender/GLB and whole/cutaway images exist under its `output/` directory. These establish only rest geometry.
- First MuJoCo 3.9 force test failed after three loaded time steps with inverted elements. MuJoCo 4.0.1 completed coarse and fine 1 s force/release runs. Fine peak is 2.750080 mm, residual 0.000048021 mm, minimum volume ratio 0.964791; all 101 saved states pass the independent boundary audit. Separate SOFA evaluation adds volume-integrated support, per-segment surface/volume checks and native-error guards; its force-response evidence does not validate original-prop loading.
- All 24 original prop geometries remain unscaled in `inputs/props.json`; original S remains 220 mm. The independent loading attempt fails at 0.68559375 s: requested advance 45.601890 mm, actual advance 44.896019 mm, plane-based entered length 44.888114 mm and remainder 175.111886 mm. An element inverts and the final boundary snapshot has six intersections. These are invalid-state measurements, not capacity results. Hold, withdrawal and loaded recovery were not reached.
- Website remains closed. No new-model candidate is installed in the application.

## Geometry and integration

- New cervical/uterine volume: 170 nodes, 468 tetrahedra, 336 boundary triangles, 32.945461 ml tissue volume. Minimum element volume 8.993954272960994e-10 m³.
- Exact boundary-node bindings replace atlas-vertex extrapolation. Twelve vaginal collar nodes are also cervical-base nodes. The former closed disk, diametral fibers and disk-planarity constraint are removed from the production solver.
- Initial reuse of the previous vaginal geometry failed an independent Blender BVH check: 1,241 nonadjacent triangle intersections. The original-S diagnostic was stopped manually after accepted frame 68 (48.923475 mm advance), before the old 88.615 mm endpoint. That run is not acceptance evidence and produced no candidate.
- `pelvic-authored-wall.ts` replaces the previous vaginal wall with a Hermite loft and an annular elliptical roof, registered to the original entrance ellipse, outer vault ellipse and cervical base. Latest independent per-organ rest self-intersections: vagina 0, cervix 0, uterus 0. Initial bone checks on vertices/edge midpoints/face centroids: 0 penetrations beyond 2e-7 m.
- Rest visuals regenerated in `assets/pelvic-self-built/whole.png` and `cutaway.png`. Review shows a continuous wall and roof, no former jagged cut, and a thick cervical/uterine cavity. These are rest-geometry renders only.
- Runtime export, `.blend` and `.glb` are in `assets/pelvic-self-built/`; generation does not start a web service.

## Loading and evidence contract

- `driveEnd` now equals the unchanged prop length plus the existing 8 mm feed allowance. It is independent of the static anatomical reference length.
- Replaced the test protecting the former ceiling. Catalogue and candidate gates require a full loading request and either achieved travel or an explicit physical stop. Numerical failure does not qualify as an anatomical stop.
- Cycle reports now store requested/achieved/inside/outside/blocked values and separate loading outcome fields. Partial trajectories can be saved for inspection but never become accepted candidates.
- UI includes requested versus actual feed. Timeline version is `pelvic-authored-v8-2026-11-29`; manifest remains empty.
- Experimental WASM path now constructs the actual coarse wall and attaches the authored boundary by its node indices. Its former convex hulls cannot replace the newly authored cavity. This remains an experimental path, not the production solver.

## Checks recorded so far

- Core plus authored-model tests: 33/33 passed after wall replacement.
- Experimental WASM regression: 5/5 passed after index/topology adaptation.
- Apical load transmission and rigid transport: 2/2 passed before the wall replacement; rerun in the structural suite remains pending.
- Typecheck and build passed. Lint passed with the existing unused `aspect` warning; build retains the existing chunk-size warning.
- Shared regressions and focused structural regressions are running. Original-S full-cycle, loaded independent geometry and actual continuous browser playback remain pending.

The workspace has no Git repository. A pre-integration backup is retained at `.backup-20261129/authored-integration-1795925043050`. Graph targets are not indexed and the attempted incremental graph update returned no source nodes; graph zero-impact output is not evidence of safety. Call sites were checked through source search and tests.
