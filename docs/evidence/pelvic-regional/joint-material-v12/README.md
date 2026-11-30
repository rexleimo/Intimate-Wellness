# Experimental joint material/contact projection

This directory records the isolated material-contact investigation, not a completed production validation. Overall effect remains rejected.

The eager Gram-matrix implementation reproduced two successful old-state withdrawal probes. Its three full-cycle attempts were stopped after about 1200 seconds each; their partial logs and interruption record are retained. They are not full passes.

Lazy coefficient evaluation passed three exact comparisons. Each checked 64 active joint corrections and 24 ordinary fallbacks, including every particle coordinate, every material multiplier and the returned contact multiplier/change. The original M, original L and transparent M cases therefore cover 264 compared contact operations. The earlier `material-equivalence-M/L.json` files sampled only fallbacks; use the later `material-active-equivalence-*.json` files for active-projection coverage. These local benchmarks do not establish full-cycle preparation time.

The baseline kernel is preserved with a `.ts.txt` suffix in `source/`; its hash is recorded there. The suffix prevents historical source copies from entering the application's TypeScript build. Current production source and its complete-cycle evidence are recorded separately in `joint-stabilized-v13`.
