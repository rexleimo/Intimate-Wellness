# ADR 0012 — Whole-wall material reserve and bounded uterine preparation

Date: 2026-11-28. Status: current local candidate; effect acceptance remains pending.

## Problem

The transparent M candidate stopped at 30.5 mm near the entrance. The lower regional material reference was only the maximum static local cross-section (70.9615 mm), so the 12-sided entrance reached its retained material domain before the shaft reached the fornix. The abdominal surface moved by about 0.04 mm and was almost invisible. Long holds and sub-threshold rebound residuals also repeated expensive solves, while the generic 15 s Worker budget rejected otherwise valid pelvic work.

## Decision

1. Use the constructed vaginal side-wall area, excluding the cervical closure, divided by route length as an area-equivalent circumference (81.5671 mm for the current atlas). Each regional material reference is the larger of this whole-wall value and its existing regional section estimate. This models axial recruitment of wall area rather than treating one local section as all available material. It remains an uncalibrated geometric assumption; the 1.2 strain bound is unchanged.
2. Cap prescribed uterine travel at the vaginal vault reference (`anatomy.length + 8 mm`) while retaining the established feed curve and physical clock. Do not request full-length insertion through the cervical/uterine reference body. This is a route boundary, not a capacity claim or first-contact latch.
3. Retain the per-iteration wall candidate refresh from ADR 0011. Add sample-local exact nearest-segment seeds and a contiguous rest-coordinate AABB tree for embedded surface samples. Preserve sample order, coordinates, multipliers and release corrections.
4. Use full unilateral contact correction for pinned rigid props; retain 0.65 relaxation for flexible props. Contact tolerance, rod-length tolerance, rollback and material bounds are unchanged.
5. Memoize a valid stationary hold after 0.25 s (five damping time constants), or earlier below 0.01 mm motion. Snap sub-0.01 mm withdrawal residuals to exact rest. These are numerical settling rules below the 0.1 mm contact tolerance.
6. Encode the actual solved abdominal displacement with an automatic color scale and a numeric peak readout. Keep 1×/5× geometry and millimetre readouts unchanged; retain the bowel display mapping.
7. Give the pelvic Worker explicit 60 s/frame and 900 s/run guards. The guard prevents false generic-budget rejection; it is not a performance acceptance criterion.

## Evidence

- Transparent M strict Node cycle: 301/301 frames, 88.6153 mm maximum model advance, no numerical-failure frame, full withdrawal and exact wall rest, 388.72 s in the recorded run.
- Original M strict Node cycle: 301/301 frames, 88.6153 mm maximum model advance, no numerical-failure frame, full withdrawal and exact wall rest, 287.90 s in the recorded run.
- Sampled displayed wall/cervix/uterus gaps remained within the existing 0.15 mm test threshold; accepted contact residual stayed below 0.1 mm.
- Transparent M actual browser cycle: PASS in 644.61 s preparation. Depth 88.6 mm, abdominal bulge 0.84 mm, actual 1× abdominal mesh maximum displacement 1.403 mm, full withdrawal/rebound, English/Chinese, 390 px mobile layout and resource disposal passed.
- Exact embedded-query microbenchmark: 36,395 samples, 120 calls, identical results, 3.049 s exhaustive versus 0.889 s with the spatial tree in that local run.

Artifacts: [whole-wall-v22](../evidence/pelvic-regional/whole-wall-v22/).

## Limits

Only original M and transparent M received complete local cycles. The full 24-profile catalogue, original-M browser cycle, coupled bone separation, clinical calibration and user visual acceptance remain incomplete. Model depth, force, pressure and abdominal displacement are not human measurements or safety thresholds.
