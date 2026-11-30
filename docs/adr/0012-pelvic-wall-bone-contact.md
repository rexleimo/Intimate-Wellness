# ADR 0012 — Sampled pelvic wall/bone contact

Status: **superseded by [ADR 0013](0013-pelvic-mechanism-illustration.md)**. The rejected experiment below used bone residual as a rollback gate; 0013 installs bone separation as the final projection with residual readings instead. Effect acceptance remains pending.

## Problem

The v23 clear M saved peak contained 43 displayed vaginal samples inside pubis, with maximum sampled depth 0.63627 mm. Sacrum, cervix and uterus were clear in that saved state. The solver constrained wall/prop, cervical face, embedded cervical/uterine surfaces and material bounds, but not wall/bone separation.

## Decision

Add a static oriented pubis/sacrum distance query using the existing Rapier dependency. Bone triangle orientation is normalized without changing source vertices or faces. The query provides conservative AABB rejection, signed distance and outward normal; it is disposed after each worker job.

Add sampled reciprocal wall/bone contact for the same displayed wall samples and transpose Jacobians used by wall/prop contact. A fixed bone absorbs the opposite force and bending moment. Positive multipliers receive release correction after separation. Bone projection is a bounded post-step projection after the ordinary elastic/contact solve; exhaustive residual checks gate each sweep and a failed projection restores the previous state. Bone residual participates in rollback, snapshot and restore.

The interactive Worker creates the bone query for uterine jobs and passes it through `solveContactTimeline` to the solver. Direct synchronous callers may omit it; production browser jobs and bone-aware validation runners do not. This keeps the existing solver API synchronous while allowing asynchronous WASM initialization at the worker boundary.

## Limits

- Current contact covers the vaginal wall only. Cervical/uterine-to-bone, prop-to-bone and mutual-organ collision remain unresolved.
- Contact is sampled at existing wall vertices, edge midpoints, face centers and rim samples; it is not continuous triangle collision detection.
- Bone geometry and orientation come from the atlas. No bone motion, soft-tissue layer or patient-specific anatomy is added.
- No contact tolerance, material bound, prop dimension or drive target is relaxed.

## Acceptance

Require the focused bone-contact unit regression, a from-rest transparent M prefix with no solver failure and no independently detected wall/bone penetration, then a complete numerical cycle and actual saved-peak viewport review. A replay from the already-penetrating v23 peak is diagnostic only and cannot validate the new model. Original M, full catalogue, browser policy, visual shape and human calibration remain separate gates.
