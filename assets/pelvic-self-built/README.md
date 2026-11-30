# Authored pelvic tissue model

Current status: geometry built and integrated; full 220 mm original-S loading has not yet passed acceptance.

Open `pelvic-self-built-v1.blend` in Blender, or import `pelvic-self-built-v1.glb`. `whole.png` and `cutaway.png` show the actual exported rest mesh. The Blender file includes separate whole-tissue, cutaway and atlas-bone collections. The cutaway uses a real plane intersection; it does not delete complete triangles to approximate a cut.

`model.json` exports the same anatomy constructed by `loadContactAnatomy('uterus')`. The cervical/uterine boundary is exactly the boundary of 468 tetrahedra with 170 nodes. Twelve base nodes are shared with the vaginal collar in the solver. The vaginal surface is the existing common display/contact refinement of the newly authored 19 × 12 wall. `reference.json` retains the initial atlas registration snapshot for context.

The vaginal entrance and cervical canal are open. The annular vaginal roof returns around the cervix; there is no extra disk covering the cervical tissue. The cervical canal/cavity is narrow and does not establish a traversable route for a full-size prop.

Units are metres. Runtime axes are x lateral, y superior, z anterior. Blender uses the equivalent x, −z, y placement; glTF export restores the normal glTF up-axis convention. The original 24 prop profiles are unchanged.

Rebuild from the project root:

```text
node --experimental-transform-types scripts/build-pelvic-authored-model.mjs
node scripts/build-pelvic-blender.mjs --audit
node scripts/build-pelvic-blender.mjs
```

`quality.json` checks positive tetrahedra, boundary edge topology/orientation and initial bone penetration at surface vertices, edge midpoints and face centroids. `triangle-audit.json` uses an independent Blender triangle BVH to check nonadjacent self-intersections within each of the three organs. Neither report establishes large-deformation validity, separation between every organ pair, material calibration or successful full insertion.

The driver now requests the full prop feed. The complete-cycle report must distinguish requested travel, achieved advance, inside/outside material length and the reason for any shortfall. The website remains shut down; these build commands do not start it.
