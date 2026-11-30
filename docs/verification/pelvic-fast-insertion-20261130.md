# Pelvic insertion animation — fast elastic route

Delivered on the existing service at `http://127.0.0.1:3027` (`models/pelvic-rebuild/serve.mjs`, PID 26160).
No additional service was started; port 3028 stays closed.

## What changed

`models/pelvic-rebuild/fast_animate.py` computes the five-phase insertion cycle with a
quasi-static linear-tetrahedral elastic solve and projected radial contact instead of the
libuipc FEM/IPC pipeline. A full 7.3 s cycle now takes about 80 s instead of 70–90 minutes.

Five defects made every earlier attempt fail:

1. `assemble` returned `matrix + matrix.T - diags(diagonal)`. Element blocks are already full
   12×12, so the assembled matrix was symmetric and that line doubled every off-diagonal
   term, making the operator indefinite. Rest states looked fine because nothing was loaded.
2. Contact used the nearest-face normal for the inside test. On a 220 mm shaft that gives the
   wrong sign for distant nodes: 662 of 700 flagged nodes were false positives, and one was
   forced 21.7 mm. Replaced with an analytic outer-radius profile sampled in the prop's own
   axial frame.
3. Contact was imposed by a penalty split of 1e7 over the diagonal, which stalled the
   conjugate gradient. Contact nodes are now eliminated as Dirichlet data; the reduced
   operator stays near condition 1e3.
4. With no node inside the prop, `step` returned the previous state, so the tissue never
   sprang back after withdrawal. It now returns the undeformed body.
5. The safety projection between keyframes snapped nodes to the prop surface after the
   solve, which inverted elements. The push is capped at 1 mm per iteration, penetration
   below 0.25 mm is left alone, and the displacement field is relaxed over mesh edges.

## Result

| item | value |
| --- | --- |
| frames | 440 (static rest frame + 439 report frames) |
| vertices | 97,904 |
| trajectory | 516,933,120 bytes |
| peak tissue displacement | 2.34 mm |
| minimum J over the cycle | 0.607 |
| recovery displacement | 0.000 mm |
| solve time | 80 s |

`cycleCheck.playbackAccepted` is true for all seven checks. `delivery.kind` is
`mechanism-illustration` and `modelAndMotionAccepted` remains false: the geometry and
materials are declared, uncalibrated assumptions, and the page keeps the
"机制示意，不是精确仿真" label.

## Verification

`check_viewer.py` passed on Chrome headless at 1440×1000 and 390×844: no page errors, no
horizontal overflow, scrub reached every phase frame (settle 4, load 66, hold 73,
withdraw 109, recover 439), and a full play observed 静止 / 加载 / 保持 / 退出 / 恢复.

The previous 962-frame playback baseline is kept at
`models/pelvic-rebuild/output/fast-animation/previous-playback/`.
