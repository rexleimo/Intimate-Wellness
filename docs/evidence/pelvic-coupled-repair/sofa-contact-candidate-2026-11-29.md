# SOFA contact and dissipation candidate — 2026-11-29

**Overall: NOT ACCEPTED.** A low-load native contact/release cycle passes at two time steps. The 0.1 N contact stress experiment still fails. Original-S loading has not been implemented or accepted in this backend.

## Implementation

`sofa_contact.py` owns the native contact pipeline used by the real tissue scene and the diagnostic sample. `sofa_scene.py` now accepts an explicit mechanics configuration and reads its contact clearance instead of hardcoding zero. `mechanics.json` remains the historical SVK/tangent-Rayleigh experiment. `mechanics-contact-candidate.json` is separately selected with `--mechanics`: Neo-Hookean, the existing 22.2222/s mass drag, zero tangent-stiffness damping, and 1 micrometre numerical contact clearance. Young moduli, Poisson ratios, tissue dimensions, material strain bounds, friction, and the 1e-10 aggregate constraint acceptance bound are unchanged.

Mass-only damping is an explicit change to the candidate's constitutive assumptions. It is not the same dynamics as the beta=0.01 tangent-Rayleigh experiment and is not calibrated tissue viscosity. It removes the demonstrated source of active damping; it does not establish stability or inversion safety at large load.

Verification captures source/configuration hashes at startup and refuses acceptance if any tracked input changes during execution. The report retains rejected state coordinates, native iteration/error diagnostics and the last accepted state separately. Contact segments enter the accepted record only after both continuous surface and determinant checks pass. Existing reports are archived before replacement.

## Damping defect

`output/sofa-dissipation-fixtures.json` subtracts stationary and moving forces at identical homogeneous deformations. Rigid spin has unit angular speed; elastic force cancels in the subtraction. For Neo-Hookean under 10% axial compression, beta=0.01 tangent-Rayleigh damping produces **+2.3856941e-5 W**, despite the declared positive mass drag. With beta=0, power is **-1.2569421e-7 W**, matching `-alpha * sum(m_i * |v_i|^2)`.

The 12 fixtures cover SVK and Neo-Hookean at compression ratios 1, 0.9 and 0.5, each with and without tangent-stiffness damping. All mass-only fixtures are passive and match the independent power formula. Both compressed tangent-Rayleigh laws can supply positive power. This identifies a damping-model defect independently of the contact failure; it does not prove that damping is the sole cause of that failure.

## Native contact/release evidence

The diagnostic is a single 10 mm tetrahedron above a large stationary plane. Its apex is above the support triangle centroid. Four springs supply 0.5 N/m total support; these are fixture supports, not the anatomical model's 50 N/m support. Force ramps from 0.02 to 0.06 s, holds until 0.12 s and is then removed. Tangential force is one tenth of the normal force. Recovery runs to 1 s through native dynamics. The cycle plane is a single triangle; this experiment does not validate internal triangulation seams, anatomical contact or containment.

| Experiment | Native result | Independent geometry / recovery |
| --- | --- | --- |
| 0.001 N normal, 1 ms step | Pass; contact exercised then released | 1,000 accepted segments; peak displacement 1.056998 mm; final 0.000011321 mm; minimum volume ratio 0.999098 |
| 0.001 N normal, 0.5 ms step | Pass; contact exercised then released | 2,000 accepted segments; peak displacement 1.060437 mm; final 0.000026816 mm; minimum volume ratio 0.998699 |
| 0.1 N normal, 1 ms step | **Fail at 0.048 s** | Rejected boundary crossing; attempted minimum plane gap -2.320018 mm; preceding 47 segments accepted |

Both small-load runs retain positive approximately 1 micrometre plane gaps and aggregate constraint errors below 1e-10. Peak displacement differs by about 0.33% between the two steps. Two resolutions are a sensitivity check, not a convergence proof. The high-load run fails despite a native aggregate error of 8.36e-12; native convergence alone is insufficient.

Evidence paths under `models/pelvic-independent/output/`:

- `sofa-contact-candidate-small-cycle.json`
- `sofa-contact-candidate-small-halfstep.json`
- `sofa-contact-candidate-cycle.json`
- `sofa-dissipation-fixtures.json`
- `sofa-contact-regressions.log`

The complete fine-tissue candidate force/release experiment also passes at 1 ms: 0.1 N acts from 0.02 to 0.12 s, followed by free recovery to 1 s. Peak displacement is 3.046527 mm, final displacement 0.000076301 mm, and minimum volume ratio 0.970621. All 1,000 linear motion segments pass independent CCD and determinant checks. No contact constraints activate, so this is not a loaded contact result. Runtime is 227.69 s. `sofa-contact-candidate-response.json` and `.npz` retain the run, with no input drift or native warnings.

Blender independently checks all 101 saved snapshots and finds zero nonadjacent boundary intersections among 3,552 triangles. Evidence: `sofa-contact-candidate-response-triangle-audit.json`; its model and trajectory hashes match the native report. The snapshot audit and continuous linear-segment checks have distinct scopes, neither certifies exact continuous dynamics.

## Reproduction

```text
node models/pelvic-independent/run-python.mjs -m unittest -v test-tissue test-contact-guard test-sofa-health test-sofa-contact
node models/pelvic-independent/run-python.mjs verify-sofa-dissipation.py
node models/pelvic-independent/run-python.mjs verify-sofa-contact.py --cycle --force 0.001 --mechanics mechanics-contact-candidate.json --label sofa-contact-candidate-small-cycle
node models/pelvic-independent/run-python.mjs verify-sofa-contact.py --cycle --force 0.001 --timestep 0.0005 --mechanics mechanics-contact-candidate.json --label sofa-contact-candidate-small-halfstep
node models/pelvic-independent/run-python.mjs verify-sofa-contact.py --cycle --mechanics mechanics-contact-candidate.json --label sofa-contact-candidate-cycle
node models/pelvic-independent/run-python.mjs verify-sofa-response.py --mechanics mechanics-contact-candidate.json --label sofa-contact-candidate-response
node models/pelvic-independent/run-blender.mjs --audit --response sofa-contact-candidate-response
```

The 0.1 N contact command intentionally exits 1. It is retained as the active stress failure, rather than substituting the successful 0.001 N run for that gate.

## Review verdict

VERDICT:
FILES_REVIEWED:
  - models/pelvic-independent/sofa_contact.py: lines 1-26 (added; shared native contact setup)
  - models/pelvic-independent/sofa_scene.py: lines 1-58 (changed; explicit configuration and shared pipeline; concurrent damping changes preserved)
  - models/pelvic-independent/verify-sofa-contact.py: lines 1-202 (changed; load/release protocol and rejection evidence)
  - models/pelvic-independent/verify-sofa-response.py: lines 1-138 (changed; configuration selection and input drift checks)
  - models/pelvic-independent/verify-sofa-dissipation.py: complete file (added; independent damping-power fixture)
  - models/pelvic-independent/test-sofa-contact.py: complete file (added; real scene configuration regression)
CHECKS:
  - PASS: native regression command above, 11/11 tests, including a real native run with a deliberately modified isolated input that must fail with InputDrift.
  - PASS: node models/pelvic-independent/run-python.mjs -m py_compile sofa_contact.py sofa_scene.py verify-sofa-contact.py verify-sofa-response.py verify-sofa-dissipation.py test-sofa-contact.py
  - PASS: verify-sofa-dissipation.py; all six mass-only powers match the independent formula; native diagnostics empty.
  - PASS: small-load contact cycle at 1 ms and 0.5 ms; independent CCD and volume checks on every accepted segment.
  - PASS: full fine-tissue force/release command above; 1 s completed and 1,000 accepted segments; no contact activated.
  - PASS: independent Blender response audit command above; all 101 saved states clear, model and trajectory hashes match.
  - FAIL: 0.1 N contact cycle; independent boundary collision at 0.048 s.
  - Graph: target Python files were not indexed; no structural safety claim inferred from empty impact results.
  - Toolchain: no configured Python linter in this research module; syntax compilation and native regressions ran. Frontend build/tests were outside this standalone change. Workspace has no Git metadata.
CODE:
  > 'passed': completed and exercised and (not args.cycle or recovery and deformed),
  > 'fullLoadingAccepted': False, 'records': records}
VALIDATION:
  REJECTED — score: 0, complete: false,
    missing: [robust high-load coupled contact/inversion treatment, original-S full loading/withdrawal/recovery, anatomical supports and calibration, spatial/time convergence, page acceptance]
    next_actions: [use the retained 0.1 N failure to validate a nonlinear admissible contact step before increasing scope; port the unchanged original prop only after the backend gate passes; complete independent geometry and anatomy checks before page integration]

retry_budget: 3 remaining: 2
