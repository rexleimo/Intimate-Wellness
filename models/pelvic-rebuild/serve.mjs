import http from "node:http";
import { readFile } from "node:fs/promises";
import { stat } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("./", import.meta.url));
const dataRoot = path.resolve(process.env.PELVIC_DATA_ROOT || root);
const port = Number(process.env.PELVIC_VIEWER_PORT || 3027);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error("Invalid pelvic viewer port");
const three = fileURLToPath(new URL("../../node_modules/three/", import.meta.url));
const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".json": "application/json",
  ".bin": "application/octet-stream",
  ".blend": "application/octet-stream",
  ".png": "image/png",
};
const allowed = new Set([
  "index.html",
  "viewer.css",
  "viewer.js",
  "viewer-labels.js",
  "frame-source.js",
  "viewer-mesh.js",
  "output/preview.json",
  "output/trajectory.bin",
  "output/pelvic-rebuild.blend",
  "output/pelvic-rebuild.png",
  "output/pelvic-rebuild-exterior.png",
  "output/pelvic-rebuild-section.png",
  "output/pelvic-rebuild-insertion.png",
]);
const server = http.createServer(async (request, response) => {
  try {
    const url = new URL(request.url, "http://localhost");
    const relative = decodeURIComponent(url.pathname.slice(1)) || "index.html";
    let file;
    if (relative === "vendor/three.module.js") file = path.join(three, "build/three.module.js");
    else if (relative === "vendor/addons/controls/OrbitControls.js")
      file = path.join(three, "examples/jsm/controls/OrbitControls.js");
    else if (allowed.has(relative)) file = path.join(relative.startsWith("output/") ? dataRoot : root, relative);
    else {
      response.writeHead(404);
      response.end("Not found");
      return;
    }
    if (relative === "output/trajectory.bin") {
      const size = (await stat(file)).size;
      const range = request.headers.range;
      let start = 0, end = size - 1;
      if (range) {
        const match = /^bytes=(\d+)-(\d*)$/.exec(range);
        if (!match) {
          response.writeHead(416, { "Content-Range": `bytes */${size}` });
          response.end();
          return;
        }
        start = Number(match[1]);
        end = match[2] ? Math.min(Number(match[2]), size - 1) : size - 1;
        if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end || start >= size) {
          response.writeHead(416, { "Content-Range": `bytes */${size}` });
          response.end();
          return;
        }
      }
      response.writeHead(range ? 206 : 200, {
        "Content-Type": types[".bin"], "Cache-Control": "no-store", "Accept-Ranges": "bytes",
        "Content-Length": end - start + 1,
        ...(range ? { "Content-Range": `bytes ${start}-${end}/${size}` } : {}),
      });
      const stream = createReadStream(file, { start, end });
      stream.on("error", () => response.destroy());
      response.on("close", () => stream.destroy());
      stream.pipe(response);
      return;
    }
    const data = await readFile(file);
    response.writeHead(200, {
      "Content-Type": types[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store",
    });
    response.end(data);
  } catch {
    response.writeHead(404);
    response.end("File unavailable");
  }
});
server.listen(port, "127.0.0.1", () => console.log(`Pelvic rebuild: http://127.0.0.1:${port}`));
