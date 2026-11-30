# ADR 0015: Author the pelvic tissue model and correct the loading contract

- Date: 2026-11-29
- Status: old integration route terminated; superseded by independent reconstruction in `models/pelvic-independent/`. Full loading NOT ACCEPTED.
- Authorization: user explicitly requests rebuilding the current anatomical model after the 220 mm loading failure.
- Replaces ADR 0014's retained static-reference drive endpoint. Original prop dimensions, contact/material/rod bounds and natural recovery remain requirements.

## Problem

**2026-11-29 correction:** The user explicitly rejected further changes within the old anatomy/solver. The sections below record the historical route, not the active implementation. Loaded independent triangle checks found 68 vaginal self-intersections at frame 60 and 772 at frame 71, plus 204 cervical/vaginal intersections at rest. Original S stopped at frame 72 due to `step-timeout`, with 56.149989 mm inside and 163.850011 mm outside. These are failed numerical-model outputs, not anatomical limits. The later seven-file volume integration was reverted to its backup; the new standalone generator no longer imports application anatomy or its production solver. See the independent model's `DECISIONS.md` and the evidence progress file.

The 220 mm original S receives only 88.615 mm of allowed drive. A test protects that artificial ceiling. Completing 301 frames below it does not implement continued loading or explain the remaining 131.385 mm. Independently, the current cervical/uterine body uses a three-layer filled cage whose display geometry is extrapolated from atlas vertices. Improving solver speed does not repair either contract.

## Decision

Build authored tissue geometry in the existing metre-based, x-lateral/y-superior/z-anterior coordinate system. Atlas landmarks and fixed bone placement provide registration; the new vaginal, cervical and uterine tissue surfaces are generated and inspected as their own geometry. Preserve source assets for comparison.

Use a conforming thick-wall cervical/uterine tetrahedral mesh with an internal canal/cavity and closed fundus. The visible tissue boundary must come from the same tetrahedra that carry inertia, elastic energy, volume constraints and contact. No extrapolation of unrelated display vertices is needed for these rebuilt organs. The vaginal collar and cervical base share twelve nodes so their connection cannot open a numerical seam; existing regional bulk and anatomical attachment mechanisms remain available for reuse.

The authored vaginal wall retains an open entrance and an annular forniceal return around the cervix, with separate cervical anatomy. It uses the existing shared interpolation/contact interface so solver and display cannot diverge. Geometry is documented as a parameterized prototype derived from reference placement, not an inferred human capacity.

Independent Blender BVH checks found 1,241 pairs of nonadjacent intersecting triangles in the retained historical vaginal wall at rest. That variant's original-S loading run was stopped manually after accepted frame 68, before reaching the former endpoint; it is not acceptance evidence. The replacement wall uses a smooth Hermite loft from the original entry ellipse to the original vault outer ellipse, followed by an elliptical annular roof returning to the original cervical base. It retains the registration dimensions, 2 mm thickness and material limits. It does not follow the noisy, rotating atlas section frames that caused local folds. The new vaginal wall, cervix and uterus each have zero nonadjacent self-intersections at rest in the independent audit.

The solid currently has 170 nodes and 468 tetrahedra. Cervical/uterine modulus assumptions remain 80/30 kPa and strain limits 0.8/0.6. A six-edge strain-energy quadrature sums `E * V / (6 * restLength^2)` into each edge stiffness; shared edges accumulate contributions instead of taking the first adjacent tetrahedron. This is a discrete prototype material law, not a calibrated continuum constitutive model. Mass integrates density 1,000 kg/m³ over each element. Volume stiffness and the strict admissibility checks remain active. Reference annotations inside the cavity use affine transport; visible and contact boundary vertices use exact node identity.

The driver accepts the prop's full requested feed, bounded only by its material length and the existing per-time travel bound. It must not clamp to static route length. Continued loading can produce deformation, an explicit material/force/geometric limit, or numerical failure. Numerical failure remains failure, never a claimed anatomical endpoint. A full 220 mm request does not preassign that all 220 mm physically enter.

The prior fold-circumference material input is frozen at 0.08732395149274684 m, independently reproduced from `assets/pelvic-self-built/reference.json`. Recalculating it from the cleaned wall had inadvertently reduced the entrance material perimeter to 0.07096149565352246 m and failed the transparent-M entrance compatibility regression. The new geometry now retains the old material input and regional bounds; this number is a historical model assumption, not a calibration or a measured capacity.

## Reuse and ownership

Search-first result: **Build** the missing conforming anatomical geometry; **Extend** the existing apical-body/contact interface. Reuse the elastic system, unified constraint solver, regional support, exact prop contact and original catalogue. Existing Blender section scripts only stage atlas anatomy or prescribed illustrative shape keys; they cannot supply a new physical mesh. Blender 4.2 is installed; live MCP connection is unavailable, so export and inspect a standalone .blend/GLB using an isolated background process.

## Gates

1. Mesh: positive tetrahedral volume, conforming internal faces, closed tissue surface with an open canal entrance, no disconnected or duplicate elements, and explicit metre dimensions.
2. Mechanics: exact display-node bindings, force/moment balance, physical constraints, deformation under load and free recovery.
3. Loading: requested feed/actual feed/inside/outside/stop reason are measured separately. Original S is tested from rest through its full 220 mm command, including the interval beyond the former 88.615 mm ceiling.
4. Outcome: record a complete actual trajectory and independently inspect contact/bone separation and rendered stages. Any shortfall has a specific cause and is not reported as successful full insertion.
5. Compatibility: original 24 profiles retain their geometry; bowel and shared regressions remain valid. Service remains shut down unless the user requests reopening it; offline model renders do not start the service.

New geometry alone does not establish a successful simulation. No final delivery claim until the loading, withdrawal and visual evidence support it.
