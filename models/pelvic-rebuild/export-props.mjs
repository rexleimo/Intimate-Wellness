import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { parseMolds } from "../../app/pelvic-mold.ts";
import { createMoldCatalog } from "../../app/pelvic-mold-catalog.ts";

// Product-only bridge. No anatomy, deformation or simulation code enters here.
const source = await readFile(new URL("../../public/models/pelvic-molds.glb", import.meta.url));
const catalog = createMoldCatalog(await parseMolds(Uint8Array.from(source).buffer));
const profiles = [];
for (const [family, create] of Object.entries(catalog))
  for (const [size, mold] of create()) {
    const positions = Array.from(mold.geometry.getAttribute("position").array);
    const index = mold.geometry.getIndex();
    profiles.push({
      family,
      size,
      length: mold.length,
      rigid: Boolean(mold.rigid),
      rings: mold.rings.map(({ height, radius }) => ({ height, radius })),
      positions,
      triangles: index
        ? Array.from(index.array)
        : Array.from({ length: positions.length / 3 }, (_, i) => i),
      dimensions: {
        gaugeMM: mold.gaugeMM,
        diametersMM: mold.diametersMM,
        bodyLengthMM: mold.bodyLengthMM,
        baseWidthMM: mold.baseWidthMM,
      },
      geometryHash: createHash("sha256")
        .update(Buffer.from(mold.geometry.getAttribute("position").array.buffer))
        .digest("hex"),
    });
  }
if (
  profiles.length !== 24 ||
  profiles.find((p) => p.family === "original" && p.size === "S")?.length !== 0.22
) {
  throw new Error("Original prop catalogue dimensions changed");
}
await mkdir(new URL("./inputs/", import.meta.url), { recursive: true });
await writeFile(
  new URL("./inputs/props.json", import.meta.url),
  JSON.stringify({
    source: "Original unscaled product catalogue only",
    sourceHash: createHash("sha256").update(source).digest("hex"),
    profiles,
  }),
);
console.log(
  JSON.stringify(
    profiles.map((p) => ({
      family: p.family,
      size: p.size,
      length: p.length,
      vertices: p.positions.length / 3,
      firstRing: p.rings[0],
      lastRing: p.rings.at(-1),
    })),
  ),
);
