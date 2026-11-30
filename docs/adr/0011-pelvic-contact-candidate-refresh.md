# ADR 0011 — Per-iteration pelvic wall candidate detection

Status: implementation in progress; effect acceptance remains pending. This changes wall candidate detection and excludes invalid internal endpoint projections; it does not reverse the evidence limits or rejected effect verdict in [ADR 0009](0009-pelvic-evidence-reassessment.md).

## Problem

Ordinary pelvic iterations solved wall contact only for `activeSamples`, rebuilt every eight iterations at `app/pelvic-contact-solver.ts`. Elastic, material, plane and rod-length corrections ran every iteration. A wall sample outside the stale 2 mm candidate halo could therefore penetrate the prop for up to seven iterations without receiving a contact correction. The stationary withdrawal diagnostic found wall residual around 12.155 mm before bounded stabilization; cap and embedded residuals were micrometre-scale. This implicates wall candidate staleness, while not proving it is the only cause of the rejected cycle.

## Decision

Detect wall candidates every iteration. Retain exact projected finite-segment queries only for samples that pass a conservative capsule broadphase or already carry a positive contact multiplier. Positive multipliers must still receive release correction after separation.

Wall contact uses a projected-only segment query: a segment whose axial projection falls outside `[0,1]` cannot supply a radial wall hit. This prevents an internal bend vertex from creating a false radial penetration arbitrarily far along an adjacent segment's supporting line. It also makes the finite-capsule broadphase conservative: for every accepted projected wall hit, Euclidean distance to the finite segment equals the radial distance used by contact. Embedded solid contact retains the existing nearest-finite-point query and capsule broadphase.

Construct conservative per-segment radii from both segment endpoints and every original profile ring. Share this construction between wall and embedded contact so an interior radius knot cannot be omitted by coarse segment sampling.

For wall samples, use the weighted inner-sheet point as the broadphase center. A displayed outer vertex differs from its corresponding inner vertex by the local wall thickness along a unit director. A weighted sample therefore differs from its weighted inner point by at most the absolute weight sum times the largest participating wall thickness. Add that bound to the existing 2 mm candidate halo. Inner and outer copies of the same sample share one broadphase result using the maximum wall thickness bound, halving distant rejection queries without changing exact displayed-surface contact. All unique candidates are detected before any contact correction moves tissue or rod nodes; the solve phase then reuses that pre-sweep set. This avoids evaluating deformed thickness directors for distant samples without weakening the conservative rejection test. Exact contact geometry, gradients, force/moment transfer and acceptance checks still use the complete displayed sample.

Embedded solid candidates retain their existing eight-iteration exhaustive refresh and spatial tree. Cap contact already scans all cap samples every iteration.

A two-iteration candidate-refresh variant was also tested to reduce broadphase cost. It was slower at the recorded early contact prefix (frame 71: 29.66 s versus 16.89 s for per-iteration detection) and was stopped without a complete cycle (`two-iteration-prefix.log`). It is rejected; reducing refresh frequency allowed enough extra contact iterations to outweigh the saved queries. The per-iteration variant remains the current candidate. Its transparent M numerical cycle passes all 301 frames in 656.27 s with no numerical failure, full withdrawal/rebound and sampled displayed-surface separation. Original M reached frame 121 without a limit but was stopped at 308.97 s before completing the flexible cycle. Browser performance, bone separation and effect acceptance remain pending; the actual browser Worker currently stops at its existing 2 s/frame and 15 s total budget.

## Unchanged bounds

- Original profile dimensions and images.
- Contact acceptance residual `0.0001 m`.
- Rod relative segment-length residual `0.001`.
- Wall/cervical/uterine material bounds `1.2 / 0.8 / 0.6`.
- Existing drive targets, physical clock, rollback and unilateral multiplier rules.
- No bone collision, active arousal, calibrated material law or human capacity claim is added.

## Acceptance

Require primitive and regional regressions, exact conservative-radius coverage, thickness-bound checks, representative complete cycles with no numerical-failure frame, strict displayed-surface separation, full withdrawal/rebound and measured preparation performance. A faster query or a single successful loading prefix is not complete effect acceptance. Bone separation, credible upper-wall/organ geometry, quantitative calibration and actual desktop/mobile bilingual browser evidence remain required.
