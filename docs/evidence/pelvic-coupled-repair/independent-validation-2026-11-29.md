# Independent reconstruction: current verification boundary

The standalone generator uses its own declared dimensions, wall construction and tetrahedral assembly. It does not import the application's anatomy, atlas assets or production contact solver. Original prop geometry is a separate exported input. The site is closed.

Fine mesh: 1,778 nodes, 5,256 tetrahedra, 3,552 boundary triangles, 48 shared wall/cervix thickness-interface nodes. Rest topology and positive-volume checks passed. The coarse diagnostic has 602 nodes and 1,764 tetrahedra; it is not installed in the application.

Coarse force/release evidence lives at `models/pelvic-independent/output/coarse/free-response.json` and `trajectory-triangle-audit.json`. The 1.0 s protocol completed using MuJoCo 4.0.1, 1 ms time steps, 10,000 maximum native iterations and unchanged 1e-10 solver tolerance. A 0.1 N load was removed at 0.12 s; no position reset or prescribed recovery was applied. Maximum displacement was 2.401787 mm and final displacement 0.000015489 mm. Minimum signed element-volume ratio was 0.977554. Every step stayed within declared tensile strain and penetration bounds; 101 recorded boundary snapshots had zero nonadjacent intersections. No contact occurred during this small-load protocol, so it does not validate the contact model.

The fine mesh is running the same complete protocol. Large-strain constitutive suitability, time/space convergence, continuous collision safety, anatomical neighboring supports, and the 220 mm prop cycle remain unverified. No independent entered/remaining length has been measured yet. The old 56.149989 mm result belongs only to the failed historical model.

VERDICT:
FILES_REVIEWED:
  - models/pelvic-independent/geometry.ts: complete generated-volume implementation (changed)
  - models/pelvic-independent/wall.ts: complete authored rest surface (changed)
  - models/pelvic-independent/compile.py: complete native regional FEM scene builder (changed)
  - models/pelvic-independent/verify-free-response.py: complete force/release protocol and fail-closed checks (changed)
  - models/pelvic-independent/audit.py: complete independent snapshot triangle audit (changed)
CHECKS:
  - PASS: node --experimental-transform-types models/pelvic-independent/build.mjs
  - PASS: node --experimental-transform-types models/pelvic-independent/build.mjs --coarse
  - PASS: npx tsc --noEmit --allowImportingTsExtensions --module nodenext --target es2023 --skipLibCheck models/pelvic-independent/geometry.ts models/pelvic-independent/wall.ts models/pelvic-independent/math.ts
  - PASS: node models/pelvic-independent/run-python.mjs -m py_compile compile.py verify-free-response.py audit.py remesh.py install-engine.py inspect-engine.py render.py diagnose-integration.py
  - PASS: node models/pelvic-independent/run-python.mjs verify-free-response.py --timestep 0.001 --iterations 10000 --coarse
  - PASS: node models/pelvic-independent/run-blender.mjs --audit --coarse --trajectory
  - PASS: node models/pelvic-independent/run-blender.mjs --audit (fine rest mesh, model hash 2e8f7cf5d01a7659e85c2642fe29e830471e43ee5c3ce2b38838fe7ba5be0c54)
  - PASS: npx oxlint models/pelvic-independent/math.ts models/pelvic-independent/wall.ts models/pelvic-independent/geometry.ts models/pelvic-independent/build.mjs models/pelvic-independent/run-python.mjs models/pelvic-independent/run-blender.mjs scripts/export-independent-props.mjs (7 files; zero warnings/errors)
  - PASS: node aios/temp/pelvic-coupled-repair/service-address.mjs (no service listener; all address checks failed to connect)
  - FAIL: initial MuJoCo 3.9 force response; 3 loaded steps produced inverted elements.
  - FAIL: fine MuJoCo 4.0.1 1 ms/2,000-iteration diagnostic; native metric did not converge.
  - PENDING: full fine force/recovery run and independent loaded audit.
  - PENDING: original S full cycle, neighboring anatomy, remaining 23 profiles, and page integration.
CODE:
  > 'protocolCompleted': failure is None and args.duration >= 1.0,
  > 'fullLoadingAccepted': False
VALIDATION:
  REJECTED — score: 0, complete: false,
    missing: [fine force/recovery evidence, spatial/temporal convergence, continuous contact, anatomical neighboring supports, original-S cycle, other 23 profile cycles, page integration]
    next_actions: [finish the running fine protocol and audit its snapshots, compare resolutions and timesteps, validate a suitable 3D contact/material backend, add independently authored anatomical supports, implement and measure the unchanged prop cycles, integrate only after these gates pass]

retry_budget: 3 remaining: 2

This verdict rejects full delivery; the coarse small-load result is a narrower passed check. No release, commit or push was performed. The workspace has no Git repository; pre-commit/CI setup is not present for the independent research module. Structural graph queries did not index its new files, so zero reported impact is not evidence of isolation; source imports were inspected directly.
