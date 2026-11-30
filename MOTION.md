# Motion contract

## Purpose

3D animation explains tissue deformation and relative risk. Motion must never imply a precise injury prediction.

## Timing

- Parameter response: 180–320 ms spring settle
- Module transition: 220 ms cross-fade and 12 px vertical lift
- Playback rate: fixed educational timeline, user can pause
- Camera reset: 450 ms ease-out
- Risk panel update: 160 ms cross-fade

## Causality

- Depth and diameter controls directly drive simulation targets.
- Tissue motion follows spring-damper response, not linear interpolation.
- The former depth-driven vaginal elevation scenario was rejected and removed. The replacement contact implementation was also rejected by the user. Its first-vault-contact stop is not a validated capacity endpoint. Regional geometry, supports, physiology and surrounding tissue coupling need reconstruction. Shared organ translation and depth-prescribed swelling remain prohibited. See `docs/adr/0009-pelvic-evidence-reassessment.md`.
- Organ displacement follows local pressure and path curvature.
- Tear/perforation indicators appear only after threshold crossing and remain abstract.

## Reduced motion

- Respect `prefers-reduced-motion: reduce`.
- Disable automatic camera drift and nonessential transitions.
- Keep parameter changes immediate or use a single 120 ms fade.
- Provide pause and step controls.

## Safety

- Clinical lumen demonstrations only: anatomy is the subject, framed as a teaching mechanism with transparent tissue, depth readouts and no erotic framing.
- No sound or suggestive camera angles.
- No green “safe” state.
- Persistent label: “机制示意，不是精确仿真”。

## Gate

Before completion:

1. Check all animated elements have reduced-motion behavior.
2. Verify pause stops simulation time.
3. Verify reset returns parameters and camera to defaults.
4. Verify module switch does not leak animation state.
