# Fixed drive endpoint conflicts with the requested loading behavior

Status: confirmed acceptance gap and driver truncation; no production fix or new model accepted.

The user reports a 220 mm prop stopping around 87 mm with approximately 130 mm left, and asks why the anatomy is not rebuilt if its model is the problem. Read-only initialization and existing evidence identify an explicit driver ceiling. The service and all long-running validations remain stopped.

## Measured configuration

`drive-end-audit-2026-11-29.json` initializes the actual anatomy and solver but advances no simulation frames:

| Quantity | Value |
| --- | ---: |
| Original S material length | 220 mm |
| Static reference route length | 80.61528762064178 mm |
| Solver drive endpoint | 88.61528762064178 mm |
| S material length beyond that drive endpoint | 131.38471237935823 mm |
| Original M material length | 290 mm |
| M drive endpoint | The same 88.61528762064178 mm |

`app/pelvic-contact-solver.ts:390` sets `driveEnd = Math.min(profile.length + 0.008, anatomy.length + 0.008)`. Line 400 clamps the intended request to that endpoint before substep integration. The reference length is static; deformation does not extend this imposed feed ceiling. The ceiling itself does not set `blocked` or a `limit` reason.

Earlier-source report `original-M-300-1795891227532.json` reaches the exact ceiling at frame 75: requested 89.991618 mm, actual advance 88.615288 mm, inside 88.587598 mm, `limit: null`. This historical report is evidence of the truncation path, not current complete-cycle acceptance. The numeric ceiling closely matches the user's description; the user's live screenshot/session has not been reconstructed.

## Why existing checks missed the requested behavior

- `tests/pelvic-contact.test.mjs:727` explicitly requires the solver endpoint to equal reference length plus 8 mm and remain shorter than the prop.
- The loaded-catalogue test at line 755 requires 301 frames, entry greater than zero, contact/material/rod feasibility, complete withdrawal and recovery. It does not require reaching the requested loading target or a justified physical stop.
- `scripts/verify-pelvic-coupled.mjs:67` accepts numerical cycle completion from frame count and absence of a solver failure. Completion of the time interval does not establish completion of the loading objective.
- Shared 92/92 results cover other behavior and must not be cited as evidence that the coupled pelvic 220 mm case achieves its requested loading behavior.

The earlier handoff forbade changing `driveEnd`, and ADR 0014 retained that restriction. Applying it without exposing its conflict with the user's intended loading behavior was a requirements/acceptance error. Performance optimization does not resolve this ceiling. Do not resume the previous validation queue as though its gates prove the requested result.

## Anatomy and corrected direction

The current mechanics already includes custom geometry: a 19×12 vaginal shell, a cervical/uterine body with three radial layers and tetrahedra, a coarse regional support grid and simplified bladder/rectum bodies. The cervical/uterine display is bound to this coarse body using atlas surfaces and landmarks. This is a reduced prototype; its large-deformation capability and material response have not been established by the passing checks.

Replacing only the uterine display mesh will not remove the driver ceiling or validate the remaining loading path. Rebuilding the physical model should address the vaginal wall, forniceal topology, cervical contact, movable cervical/uterine body, anatomical support and neighboring-organ contact together. The cervical canal is not an automatic continuation of the vaginal prop route.

Corrected acceptance must explicitly track requested travel, achieved feed, actual inside/outside material lengths, tissue deformation and the reason for any shortfall. Static reference length must not masquerade as a physical capacity. After reaching the reference length, continued requested loading must either produce an accepted coupled response or an explicit, evidenced failure/model-domain limit. A demand for 220 mm travel does not by itself prove that all 220 mm can physically enter; rebuilding must not preassign that outcome by enlarging anatomy, deleting contact or relaxing constraints.

Future implementation must revise the conflicting driver/test contract and establish suitable mechanics before treating a full animation cycle as delivered. No solver parameters or production geometry were changed during this audit.
