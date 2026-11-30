# Clean rebuild decision and verification — 2026-11-29

> Historical evidence for the first clean-rebuild geometry. The user subsequently rejected its appearance and supplied four anatomical reference images. The current geometry is `closed-wall-entry-03`, and its original-S demonstration now passes playback gates; see [CLOSED_WALL.md](CLOSED_WALL.md). Frozen simulations below are reproducible from their `inputs/`, but do not establish current-geometry validity.

The user explicitly asked to abandon the current modeling route and rebuild from scratch. `models/pelvic-rebuild` is now the active new-model entry. Its CAD recipe, volumetric meshes, CUDA scene, independent checks, Blender file and browser renderer are new. Product geometry and prior anatomical research are retained as inputs. The old implementation is historical evidence, not a dependency of the new solver or anatomy.

The design separates CAD construction (`anatomy.py`), original product import/meshing, native integration (`simulate.py`), independent boundary checks, viewer export and rendering. libuipc is selected for a coupled GPU FEM/contact path available on this RTX 4060. This establishes tool availability, not acceptance of loaded behavior. Reusing the previous anatomy/solver was rejected by the user. Returning a prescribed tissue animation would not meet the retained causality requirements.

Final viewer evidence is static. The full movement objective remains blocked by independent contact verification. The diagnostic variants are retained under `output/`; neither loosening geometry checks nor accepting endpoint-only geometry was adopted. The wider contact-distance/disabled-prop-self-contact experiment was rejected and reverted. The retained configuration enables all native self-contact and uses a 5 micrometre activation distance.

VERDICT:
FILES_REVIEWED:
  - `anatomy.py`: complete new CAD/mesh builder; creates three new connected domains.
  - `export-props.mjs`, `build_prop.py`: complete new product-only bridge and original-surface volume meshing.
  - `simulate.py`, `mesh_checks.py`, `diagnose_contact.py`: complete new CUDA scene, interval checks and rejection evidence.
  - `prepare_view.py`, `viewer.js`, `viewer.css`, `index.html`, `serve.mjs`: complete new standalone viewer.
  - `render_blender.py`: complete new background Blender generation.
  - `test_rebuild.py`, `check_viewer.py`, `pyproject.toml`, `requirements.txt`, `run.mjs`: new tests and local toolchain.
CHECKS:
  - PASS: `node models/pelvic-rebuild/run.mjs mesh_checks.py`; closed surfaces, positive rest volumes, no boundary intersections.
  - PASS: `node models/pelvic-rebuild/run.mjs -m unittest test_rebuild -v`; 6/6 anatomical-space, boundary-mapping, original-surface and mismatched-output rejection tests.
  - PASS: `node models/pelvic-rebuild/run.mjs simulate.py --label final-rest --duration .1 --rest`; 10 native steps, effectively zero drift, no native warnings/errors, no input drift.
  - FAIL: `node models/pelvic-rebuild/run.mjs simulate.py --label final-original-S --duration .3`; independent continuous surface check at step 27. Frozen source and geometry are in that run's `inputs/`.
  - PASS: Python syntax compilation of all ten source/test scripts.
  - PASS: `uvx ruff check models/pelvic-rebuild`; all checks passed under `pyproject.toml`.
  - PASS: Oxlint on the new JavaScript entry points and viewer.
  - PASS: Blender 4.2 background creation/save/render; resulting `.blend` and 1000×1000 preview opened for inspection.
  - PASS: `py -3.12 models/pelvic-rebuild/check_viewer.py`; desktop/mobile, no horizontal overflow or page errors, section/neighbor controls, reset, reduced-motion no-autoplay.
  - NOT RUN: playback/pause time validation against a complete loaded trajectory; no accepted trajectory exists. The checker conditionally exercises these only when real motion data is present.
  - Toolchain limitations: workspace has no Git metadata or Python CI/pre-commit hooks. No parallel CI system was added. Graph queries returned no indexed symbols for this new module; empty graph risk results were not treated as safety evidence. Browser connector lacks evaluation/mobile viewport controls, so installed Playwright supplied those checks. AIOS shell returned `spawn cmd ENOENT`, so host PowerShell supplied local execution.
CODE:
  > ValueError: Independent continuous surface check rejected the step
  > `output/final-original-S/report.json`: `accepted: false`, `rejectedStep: 27`, `inputDrift: []`.
  > Current browser data: `status: geometry`, `frameCount: 1`; movement is not presented as accepted.
VALIDATION:
  REJECTED — score: 0.5, complete: false,
    missing:
      - Accepted original-S loading, hold, withdrawal and natural recovery.
      - Material-limit and calibrated support acceptance, independent loaded geometry and convergence.
      - Simulation coverage of the remaining 23 products and full application integration.
    next_actions:
      - Isolate the first inter-body transition using frozen step-26 and rejected step-27 coordinates; reconcile the native Newton path with independent segment CCD before further loading.
      - Validate material/support assumptions and actual loaded states, then compare spatial/time resolutions.
      - Extend verified new-model handling to the other original product shapes and only then migrate the full application flow.

Verification retry budget: 3, remaining: 0 for the three targeted first-contact comparisons (smaller step, alternative broad phase, contact scale). The frozen reproduction still fails independently. New geometry and static viewer are inspectable; the requested motion remains explicitly unfinished.
