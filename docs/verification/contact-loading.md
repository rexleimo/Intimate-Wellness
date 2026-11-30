# Contact animation loading

Updated 2026-11-28. This verification covers incremental preparation and profile-envelope reuse. It does not approve pelvic physiology, shape or complete-cycle performance; the existing [pelvic effect rejection](pelvic-regional-contact.md) remains in force.

The page now displays completed frames before the full animation is ready. Playback waits at the last prepared frame and resumes automatically. Seeking stays within the prepared prefix. The peak chapter becomes available only after the complete result arrives. Completed results retain the existing two-entry, 128 MiB cache.

## Measured results

The final actual browser run used the local Vite server, headless Chromium and software WebGL. These are local observations, not device-independent guarantees.

| Measurement | Result |
| --- | --- |
| Original M, page navigation to playable content | 3.156 seconds; 19 frames available |
| Switch to transparent M, playable content | 1.312 seconds |
| Return to cached bowel M | 0.265 seconds; no additional worker result messages |
| Embedded contact query benchmark | Median 1190.944 ms before, 906.175 ms after; 23.91% less time |

The query benchmark uses 80 calls per round and seven alternating rounds on the same saved loaded state. Thirty-two comparisons across solving and refresh modes preserve every returned reaction, system coordinate and multiplier exactly. This is a query benchmark, not a whole-animation preparation measurement.

[Browser report](../evidence/contact-loading/browser.json), [query report](../evidence/contact-loading/query-cache.json), [original embedded-query source](../evidence/contact-loading/pelvic-embedded-contact.before.txt), [desktop image](../evidence/contact-loading/uterus-progressive-desktop.png), [mobile image](../evidence/contact-loading/uterus-progressive-mobile.png). The images were inspected. The shallow prepared state shown in them does not validate deeper contact behavior.

## Checks

- PASS — `npm run check`.
- PASS — `npm run lint`: zero errors; existing unused `aspect` warning at `app/scene.tsx:99`.
- PASS — `npm run build`: existing large-chunk warning remains.
- PASS — `npm run test:contact-streaming`: 3/3. Covers complete streamed-frame equality, retained-buffer integrity, early real uterus output and invalid-job reporting.
- PASS — selected pelvic contact regressions: 36/36, including the new in-place profile change test. [Full output](../evidence/contact-loading/pelvic-focused.txt).
- PASS — `node --experimental-transform-types --test tests/organ-study.test.mjs`: 5/5. [Report](../evidence/contact-loading/regressions.json).
- PASS — `python scripts/verify-contact-loading.py`: 15 browser assertions, including buffering/resumption, prepared-range seeking, unknown peak protection, superseded-worker termination, both languages, mobile layout, bowel completion, final stopping/looping, cache reuse and no page errors.
- PASS — `node --experimental-transform-types scripts/benchmark-pelvic-query-cache.mjs <original-embedded-source> <saved-solver-state>`: 32 exact comparisons and seven timing rounds. The recorded run used `nswt-probe-M-85-v14-debug-0.00125-state.json` from the existing local diagnostic evidence.

Two broader attempts containing `tests/pelvic-study.test.mjs` reached the 55-second command limit. That file creates four full insertion timelines during module initialization, before test filtering. These attempts are TIMEOUT, not passes. No full `npm test`, full pelvic catalogue, or complete original M preparation benchmark is claimed.

The structural graph does not index these application targets. Its zero affected-node results do not establish isolation. The worker protocol, hook consumers, playback, final transfer, cache accounting and focused regressions were inspected directly. The workspace has no Git metadata; no Git diff, commit, push or deployment is claimed.

## Review verdict

Scope: incremental loading, playback of the prepared prefix, and exact profile-envelope reuse. Design decision: [ADR 0011](../adr/0011-incremental-contact-preparation.md).

```text
VERDICT:
retry_budget: 3 remaining: 3
FILES_REVIEWED:
  - app/contact-mechanics.ts: lines 163-193 (changed: per-frame observer)
  - app/contact-simulation.worker.ts: lines 1-29 (changed: incremental delivery and final transfer)
  - app/use-contact-simulation.ts: lines 21-88 (changed: prefix assembly and final-only cache)
  - app/contact-study.tsx: lines 64-215 (changed: prepared-range playback, waiting and status)
  - app/contact-study.css: lines 7-13 (changed: preparation status)
  - app/contact-i18n.ts: lines 27-31 (changed: bilingual loading messages)
  - app/pelvic-embedded-contact.ts: lines 17-95 (changed: value-validated profile geometry reuse)
  - tests/contact-streaming.test.mjs: lines 1-82 (added: worker integration checks)
  - tests/helpers/contact-worker.mjs: lines 1-7 (added: Node worker adapter)
  - tests/pelvic-contact.test.mjs: lines 321-337 (changed: profile mutation regression)
  - scripts/verify-contact-loading.py: lines 1-106 (added: actual browser verification)
  - scripts/benchmark-pelvic-query-cache.mjs: lines 1-82 (added: numerical and timing comparison)
  - package.json: lines 14-17 (changed: focused test command and lint/test inclusion)
CHECKS:
  - npm run check: PASS
  - npm run lint: PASS, existing warning
  - npm run build: PASS, existing warning
  - npm run test:contact-streaming: PASS 3/3
  - focused pelvic regressions: PASS 36/36
  - organ-study.test.mjs: PASS 5/5
  - verify-contact-loading.py: PASS 15/15
  - benchmark-pelvic-query-cache.mjs: PASS 32 exact comparisons
CODE:
  > active.frames = [...active.frames, ...data.partial.frames];
  > if (preparing && next === availableStep) { setStep(next); return; }
VALIDATION:
  APPROVED — score: 1.0, complete: true, missing: []
```

Remaining performance limitation: a single difficult contact frame can still require long computation. The page can show earlier content during that wait; this change does not guarantee uninterrupted playback or a short full-cycle calculation.
