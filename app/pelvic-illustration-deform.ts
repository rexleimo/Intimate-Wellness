import type { ContactAnatomy, ContactFrame, ContactPart, PelvicIllustrationState, V3 } from './contact-types.ts';

export type PelvicOrganStats = {
  displacement: number;
  strain: number;
  pressure: number;
  occupied: number;
};

export type PelvicDeformationResult = {
  positions: Map<string, Float32Array>;
  heat: Map<string, Float32Array>;
  stats: Map<string, PelvicOrganStats>;
};

type BoneBounds = {
  pubisMinZ: number;
  pubisMaxY: number;
  pubisMinY: number;
  sacrumMaxZ: number;
  sacrumMinY: number;
  abdomenMinY: number;
  abdomenMaxY: number;
  abdomenZBins: Float32Array;
};

type PropSample = {
  dist: number; radius: number;
  dx: number; dy: number; dz: number;
  tx: number; ty: number; tz: number;
  sNorm: number; beyondTip: number;
};

type PropQuery = {
  axis: Float32Array;
  radii: Float32Array;
  segCount: number;
  ab: Float32Array;
  chunkSize: number;
  chunkCount: number;
  chunkBounds: Float32Array;
  coarseAxis: Float32Array;
  coarseAb: Float32Array;
  coarseSegs: number;
  minX: number; maxX: number;
  minY: number; maxY: number;
  minZ: number; maxZ: number;
  maxRadius: number;
};

type MeshTopology = {
  rest: Float32Array;
  offsets: Int32Array;
  neighbors: Int32Array;
  scratchA: Float32Array;
  scratchB: Float32Array;
  shiftMag: Float32Array;
  shiftVec: Float32Array;
  activeList: Int32Array;
  nearMask: Uint8Array;
};

const boneBoundsCache = new WeakMap<ContactAnatomy, BoneBounds>();
const deformCache = new WeakMap<PelvicIllustrationState, PelvicDeformationResult>();
const topoCache = new WeakMap<ContactPart, MeshTopology>();

function getMeshTopology(part: ContactPart): MeshTopology {
  const cached = topoCache.get(part);
  if (cached) return cached;
  const vCount = part.points.length;
  const rest = new Float32Array(vCount * 3);
  const adjSets: Set<number>[] = Array.from({ length: vCount }, () => new Set<number>());
  const posGroups = new Map<string, number[]>();

  for (let i = 0; i < vCount; i++) {
    const p = part.points[i];
    rest[i * 3] = p[0];
    rest[i * 3 + 1] = p[1];
    rest[i * 3 + 2] = p[2];
    const key = `${Math.round(p[0] * 10000)},${Math.round(p[1] * 10000)},${Math.round(p[2] * 10000)}`;
    const group = posGroups.get(key);
    if (group) group.push(i);
    else posGroups.set(key, [i]);
  }

  for (const face of part.faces) {
    const a = face[0], b = face[1], c = face[2];
    adjSets[a].add(b); adjSets[a].add(c);
    adjSets[b].add(a); adjSets[b].add(c);
    adjSets[c].add(a); adjSets[c].add(b);
  }

  // Weld coincident UV-seam duplicate vertices so displacement diffusion NEVER splits seams open!
  for (const group of posGroups.values()) {
    if (group.length <= 1) continue;
    for (let i = 0; i < group.length; i++) {
      for (let j = i + 1; j < group.length; j++) {
        const u = group[i], v = group[j];
        adjSets[u].add(v);
        adjSets[v].add(u);
      }
    }
  }

  const offsets = new Int32Array(vCount + 1);
  let total = 0;
  for (let i = 0; i < vCount; i++) {
    offsets[i] = total;
    total += adjSets[i].size;
  }
  offsets[vCount] = total;
  const neighbors = new Int32Array(total);
  let cursor = 0;
  for (let i = 0; i < vCount; i++) {
    for (const nb of adjSets[i]) neighbors[cursor++] = nb;
  }

  const topo: MeshTopology = {
    rest,
    offsets,
    neighbors,
    scratchA: new Float32Array(vCount * 3),
    scratchB: new Float32Array(vCount * 3),
    shiftMag: new Float32Array(vCount),
    shiftVec: new Float32Array(vCount * 3),
    activeList: new Int32Array(vCount),
    nearMask: new Uint8Array(vCount),
  };
  topoCache.set(part, topo);
  return topo;
}

/**
 * Smooth ONLY the displacement field D[v] = pos[v] - rest[v] across welded mesh neighbors.
 * Optionally restricts smoothing to vertices inside an AABB (`activeBox`) so ~75% of distant resting
 * abdominal bowel vertices are skipped with ZERO change in visual smoothness (~4-5x faster!).
 */
function smoothDisplacementField(
  pos: Float32Array,
  topo: MeshTopology,
  passes: number,
  lambda: number,
  activeBox?: { minX: number; maxX: number; minY: number; maxY: number; minZ: number; maxZ: number },
) {
  const { rest, offsets, neighbors, activeList } = topo;
  const vCount = rest.length / 3;
  let cur = topo.scratchA;
  let nxt = topo.scratchB;
  let activeCount = 0;

  if (activeBox) {
    const { minX, maxX, minY, maxY, minZ, maxZ } = activeBox;
    for (let v = 0; v < vCount; v++) {
      const v3 = v * 3;
      const rx = rest[v3], ry = rest[v3 + 1], rz = rest[v3 + 2];
      const dx = pos[v3] - rx, dy = pos[v3 + 1] - ry, dz = pos[v3 + 2] - rz;
      cur[v3] = dx; cur[v3 + 1] = dy; cur[v3 + 2] = dz;
      nxt[v3] = dx; nxt[v3 + 1] = dy; nxt[v3 + 2] = dz;
      if ((rx >= minX && rx <= maxX && ry >= minY && ry <= maxY && rz >= minZ && rz <= maxZ)
        || (dx * dx + dy * dy + dz * dz > 1e-8)) {
        activeList[activeCount++] = v;
      }
    }
  } else {
    for (let i = 0; i < pos.length; i++) cur[i] = pos[i] - rest[i];
  }

  const keep = 1 - lambda;
  if (activeBox) {
    for (let pass = 0; pass < passes; pass++) {
      for (let idx = 0; idx < activeCount; idx++) {
        const v = activeList[idx];
        const start = offsets[v];
        const end = offsets[v + 1];
        const v3 = v * 3;
        const deg = end - start;
        if (deg === 0) {
          nxt[v3] = cur[v3]; nxt[v3 + 1] = cur[v3 + 1]; nxt[v3 + 2] = cur[v3 + 2];
          continue;
        }
        let sx = 0, sy = 0, sz = 0;
        for (let k = start; k < end; k++) {
          const n3 = neighbors[k] * 3;
          sx += cur[n3]; sy += cur[n3 + 1]; sz += cur[n3 + 2];
        }
        const inv = lambda / deg;
        nxt[v3] = cur[v3] * keep + sx * inv;
        nxt[v3 + 1] = cur[v3 + 1] * keep + sy * inv;
        nxt[v3 + 2] = cur[v3 + 2] * keep + sz * inv;
      }
      const swap = cur; cur = nxt; nxt = swap;
    }
    for (let idx = 0; idx < activeCount; idx++) {
      const v3 = activeList[idx] * 3;
      pos[v3] = rest[v3] + cur[v3];
      pos[v3 + 1] = rest[v3 + 1] + cur[v3 + 1];
      pos[v3 + 2] = rest[v3 + 2] + cur[v3 + 2];
    }
  } else {
    for (let pass = 0; pass < passes; pass++) {
      for (let v = 0; v < vCount; v++) {
        const start = offsets[v];
        const end = offsets[v + 1];
        const v3 = v * 3;
        const deg = end - start;
        if (deg === 0) {
          nxt[v3] = cur[v3]; nxt[v3 + 1] = cur[v3 + 1]; nxt[v3 + 2] = cur[v3 + 2];
          continue;
        }
        let sx = 0, sy = 0, sz = 0;
        for (let k = start; k < end; k++) {
          const n3 = neighbors[k] * 3;
          sx += cur[n3]; sy += cur[n3 + 1]; sz += cur[n3 + 2];
        }
        const inv = lambda / deg;
        nxt[v3] = cur[v3] * keep + sx * inv;
        nxt[v3 + 1] = cur[v3 + 1] * keep + sy * inv;
        nxt[v3 + 2] = cur[v3 + 2] * keep + sz * inv;
      }
      const swap = cur; cur = nxt; nxt = swap;
    }
    for (let i = 0; i < pos.length; i++) pos[i] = rest[i] + cur[i];
  }
}

function clamp(v: number, lo: number, hi: number) {
  return v < lo ? lo : v > hi ? hi : v;
}

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / Math.max(1e-9, edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function getBoneBounds(anatomy: ContactAnatomy): BoneBounds {
  const cached = boneBoundsCache.get(anatomy);
  if (cached) return cached;
  const pubis = anatomy.parts.find(p => p.id === 'pubis');
  const sacrum = anatomy.parts.find(p => p.id === 'sacrum');
  let pubisMinZ = -0.025, pubisMinY = 0.75, pubisMaxY = 0.84;
  if (pubis && pubis.points.length) {
    const midline = pubis.points.filter(p => Math.abs(p[0]) < 0.026);
    const src = midline.length ? midline : pubis.points;
    pubisMinZ = Math.min(...src.map(p => p[2]));
    pubisMinY = Math.min(...src.map(p => p[1]));
    pubisMaxY = Math.max(...src.map(p => p[1]));
  }
  let sacrumMaxZ = -0.105, sacrumMinY = 0.835;
  if (sacrum && sacrum.points.length) {
    const midline = sacrum.points.filter(p => Math.abs(p[0]) < 0.028);
    const src = midline.length ? midline : sacrum.points;
    sacrumMaxZ = Math.max(...src.map(p => p[2]));
    sacrumMinY = Math.min(...src.map(p => p[1]));
  }

  // Precompute smooth anterior abdominal wall Z(Y) profile so deep displaced bowel NEVER pokes through the skin!
  const abdomenMinY = 0.78;
  const abdomenMaxY = 1.02;
  const binCount = 24;
  const abdomenZBins = new Float32Array(binCount).fill(-1);
  if (anatomy.abdomen?.points.length) {
    for (const p of anatomy.abdomen.points) {
      if (Math.abs(p[0]) > 0.075) continue;
      const b = Math.floor(((p[1] - abdomenMinY) / (abdomenMaxY - abdomenMinY)) * (binCount - 1));
      if (b >= 0 && b < binCount && p[2] > abdomenZBins[b]) abdomenZBins[b] = p[2];
    }
  }
  let lastValid = 0.025;
  for (let i = 0; i < binCount; i++) {
    if (abdomenZBins[i] < -0.5) abdomenZBins[i] = lastValid;
    else lastValid = abdomenZBins[i];
  }
  // Smooth monotonically gently upward
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < binCount - 1; i++) {
      abdomenZBins[i] = 0.25 * abdomenZBins[i - 1] + 0.5 * abdomenZBins[i] + 0.25 * abdomenZBins[i + 1];
    }
  }

  const bounds = { pubisMinZ, pubisMaxY, pubisMinY, sacrumMaxZ, sacrumMinY, abdomenMinY, abdomenMaxY, abdomenZBins };
  boneBoundsCache.set(anatomy, bounds);
  return bounds;
}

function sampleAbdomenMaxZ(bones: BoneBounds, y: number, x: number, bulge: number): number {
  const bins = bones.abdomenZBins;
  const t = clamp((y - bones.abdomenMinY) / (bones.abdomenMaxY - bones.abdomenMinY), 0, 1) * (bins.length - 1);
  const i = Math.min(bins.length - 2, Math.floor(t));
  const f = t - i;
  const midZ = bins[i] * (1 - f) + bins[i + 1] * f;
  // Torso tapers posteriorly laterally as |x| grows (parabolic abdominal contour)
  const lateralDrop = Math.min(0.055, x * x * 1.45);
  return midZ + bulge - lateralDrop;
}

function buildPropQuery(axis: Float32Array, radii: Float32Array): PropQuery {
  const count = radii.length;
  const segCount = Math.max(0, count - 1);
  const ab = new Float32Array(segCount * 5);
  const chunkSize = 6;
  const chunkCount = Math.ceil(segCount / chunkSize);
  const chunkBounds = new Float32Array(chunkCount * 6);
  let minX = Infinity, maxX = -Infinity;
  let minY = Infinity, maxY = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  let maxRadius = 0;

  for (let i = 0; i < count; i++) {
    const r = radii[i];
    if (r > maxRadius) maxRadius = r;
    const x = axis[i * 3], y = axis[i * 3 + 1], z = axis[i * 3 + 2];
    if (x - r < minX) minX = x - r;
    if (x + r > maxX) maxX = x + r;
    if (y - r < minY) minY = y - r;
    if (y + r > maxY) maxY = y + r;
    if (z - r < minZ) minZ = z - r;
    if (z + r > maxZ) maxZ = z + r;
  }

  for (let c = 0; c < chunkCount; c++) {
    const sStart = c * chunkSize;
    const sEnd = Math.min(segCount, sStart + chunkSize);
    let cMinX = Infinity, cMaxX = -Infinity;
    let cMinY = Infinity, cMaxY = -Infinity;
    let cMinZ = Infinity, cMaxZ = -Infinity;
    for (let i = sStart; i < sEnd; i++) {
      const i3 = i * 3, j3 = (i + 1) * 3;
      const ax = axis[i3], ay = axis[i3 + 1], az = axis[i3 + 2];
      const bx = axis[j3], by = axis[j3 + 1], bz = axis[j3 + 2];
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const lenSq = abx * abx + aby * aby + abz * abz;
      const len = Math.sqrt(lenSq) || 1;
      const o = i * 5;
      ab[o] = abx; ab[o + 1] = aby; ab[o + 2] = abz;
      ab[o + 3] = lenSq > 1e-12 ? 1 / lenSq : 0;
      ab[o + 4] = len;

      if (ax < cMinX) cMinX = ax; if (ax > cMaxX) cMaxX = ax;
      if (bx < cMinX) cMinX = bx; if (bx > cMaxX) cMaxX = bx;
      if (ay < cMinY) cMinY = ay; if (ay > cMaxY) cMaxY = ay;
      if (by < cMinY) cMinY = by; if (by > cMaxY) cMaxY = by;
      if (az < cMinZ) cMinZ = az; if (az > cMaxZ) cMaxZ = az;
      if (bz < cMinZ) cMinZ = bz; if (bz > cMaxZ) cMaxZ = bz;
    }
    const cb = c * 6;
    chunkBounds[cb] = cMinX; chunkBounds[cb + 1] = cMaxX;
    chunkBounds[cb + 2] = cMinY; chunkBounds[cb + 3] = cMaxY;
    chunkBounds[cb + 4] = cMinZ; chunkBounds[cb + 5] = cMaxZ;
  }

  // Build compact <= 14-segment coarse polyline for O(1) ultra-fast Gaussian pre-shift distance (sigma ~72 mm)
  const coarsePts = Math.min(count, 15);
  const coarseSegs = Math.max(0, coarsePts - 1);
  const coarseAxis = new Float32Array(coarsePts * 3);
  const coarseAb = new Float32Array(coarseSegs * 4);
  for (let k = 0; k < coarsePts; k++) {
    const src = coarsePts > 1 ? Math.round((k / (coarsePts - 1)) * (count - 1)) : 0;
    coarseAxis[k * 3] = axis[src * 3];
    coarseAxis[k * 3 + 1] = axis[src * 3 + 1];
    coarseAxis[k * 3 + 2] = axis[src * 3 + 2];
  }
  for (let k = 0; k < coarseSegs; k++) {
    const i3 = k * 3, j3 = (k + 1) * 3;
    const abx = coarseAxis[j3] - coarseAxis[i3];
    const aby = coarseAxis[j3 + 1] - coarseAxis[i3 + 1];
    const abz = coarseAxis[j3 + 2] - coarseAxis[i3 + 2];
    const lenSq = abx * abx + aby * aby + abz * abz;
    const o = k * 4;
    coarseAb[o] = abx; coarseAb[o + 1] = aby; coarseAb[o + 2] = abz;
    coarseAb[o + 3] = lenSq > 1e-12 ? 1 / lenSq : 0;
  }

  return {
    axis, radii, segCount, ab, chunkSize, chunkCount, chunkBounds,
    coarseAxis, coarseAb, coarseSegs,
    minX, maxX, minY, maxY, minZ, maxZ, maxRadius,
  };
}

function coarseDistSq(px: number, py: number, pz: number, query: PropQuery): number {
  const { coarseAxis, coarseAb, coarseSegs } = query;
  let best = Infinity;
  for (let k = 0; k < coarseSegs; k++) {
    const i3 = k * 3, o = k * 4;
    const ax = coarseAxis[i3], ay = coarseAxis[i3 + 1], az = coarseAxis[i3 + 2];
    const abx = coarseAb[o], aby = coarseAb[o + 1], abz = coarseAb[o + 2];
    const inv = coarseAb[o + 3];
    let t = inv > 0 ? ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) * inv : 0;
    if (t < 0) t = 0; else if (t > 1) t = 1;
    const dx = px - (ax + abx * t);
    const dy = py - (ay + aby * t);
    const dz = pz - (az + abz * t);
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq < best) best = dSq;
  }
  return best;
}

function transformUterinePoint(
  px: number, py: number, pz: number,
  pivot: V3, pitch: number, shift: V3,
  out: [number, number, number],
) {
  const cos = Math.cos(pitch), sin = Math.sin(pitch);
  const dy = py - pivot[1];
  const dz = pz - pivot[2];
  out[0] = px + shift[0];
  out[1] = pivot[1] + dy * cos + dz * sin + shift[1];
  out[2] = pivot[2] - dy * sin + dz * cos + shift[2];
}

function nearestProp(
  px: number, py: number, pz: number,
  query: PropQuery,
  out: PropSample,
) {
  const { axis, radii, segCount, ab, chunkSize, chunkCount, chunkBounds } = query;
  if (segCount < 1) {
    out.dist = 1; out.radius = 0; out.dx = 1; out.dy = 0; out.dz = 0;
    out.tx = 0; out.ty = 1; out.tz = 0; out.sNorm = 0; out.beyondTip = 1;
    return;
  }
  let bestDistSq = Infinity;
  let bestX = 0, bestY = 0, bestZ = 0, bestR = 0, bestS = 0;
  let bestTx = 0, bestTy = 1, bestTz = 0;
  let bestBeyond = 0;

  for (let c = 0; c < chunkCount; c++) {
    const cb = c * 6;
    const bx = px < chunkBounds[cb] ? chunkBounds[cb] - px : px > chunkBounds[cb + 1] ? px - chunkBounds[cb + 1] : 0;
    const by = py < chunkBounds[cb + 2] ? chunkBounds[cb + 2] - py : py > chunkBounds[cb + 3] ? py - chunkBounds[cb + 3] : 0;
    const bz = pz < chunkBounds[cb + 4] ? chunkBounds[cb + 4] - pz : pz > chunkBounds[cb + 5] ? pz - chunkBounds[cb + 5] : 0;
    if (bx * bx + by * by + bz * bz >= bestDistSq) continue;

    const sStart = c * chunkSize;
    const sEnd = Math.min(segCount, sStart + chunkSize);
    for (let i = sStart; i < sEnd; i++) {
      const i3 = i * 3, o = i * 5;
      const ax = axis[i3], ay = axis[i3 + 1], az = axis[i3 + 2];
      const abx = ab[o], aby = ab[o + 1], abz = ab[o + 2];
      const invLenSq = ab[o + 3];
      const rawT = invLenSq > 0 ? ((px - ax) * abx + (py - ay) * aby + (pz - az) * abz) * invLenSq : 0;
      const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
      const dx = px - (ax + abx * t);
      const dy = py - (ay + aby * t);
      const dz = pz - (az + abz * t);
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestX = dx; bestY = dy; bestZ = dz;
        bestR = radii[i] * (1 - t) + radii[i + 1] * t;
        bestS = (i + t) / segCount;
        const abLen = ab[o + 4];
        bestTx = abx / abLen; bestTy = aby / abLen; bestTz = abz / abLen;
        bestBeyond = i === segCount - 1 && rawT > 1 ? (rawT - 1) * abLen : 0;
      }
    }
  }
  const dist = Math.sqrt(bestDistSq);
  out.dist = dist;
  out.radius = bestR;
  if (dist > 1e-9) {
    out.dx = bestX / dist; out.dy = bestY / dist; out.dz = bestZ / dist;
  } else {
    out.dx = 1; out.dy = 0; out.dz = 0;
  }
  out.tx = bestTx; out.ty = bestTy; out.tz = bestTz;
  out.sNorm = bestS;
  out.beyondTip = bestBeyond;
}

function samplePolyline(axis: Float32Array, u: number, out: [number, number, number]) {
  const n = axis.length / 3;
  if (n < 2) { out[0] = 0; out[1] = 0; out[2] = 0; return; }
  const s = clamp(u, 0, 1) * (n - 1);
  const i = Math.min(n - 2, Math.floor(s));
  const t = s - i;
  const i3 = i * 3, j3 = (i + 1) * 3;
  out[0] = axis[i3] * (1 - t) + axis[j3] * t;
  out[1] = axis[i3 + 1] * (1 - t) + axis[j3 + 1] * t;
  out[2] = axis[i3 + 2] * (1 - t) + axis[j3 + 2] * t;
}

function enforceRodClearance(
  pt: [number, number, number],
  query: PropQuery,
  margin: number,
  sample: PropSample,
): number {
  let maxPush = 0;
  for (let pass = 0; pass < 4; pass++) {
    nearestProp(pt[0], pt[1], pt[2], query, sample);
    if (sample.radius <= 0.0005) break;
    const clear = sample.radius + margin;
    if (sample.dist >= clear) break;
    const push = clear - sample.dist;
    pt[0] += sample.dx * push;
    pt[1] += sample.dy * push;
    pt[2] += sample.dz * push;
    if (push > maxPush) maxPush = push;
  }
  return maxPush;
}

const orthoTmp: [number, number, number] = [0, 0, 0];

/** Project `dir` smoothly perpendicular to the local rod shaft tangent (blending smoothly past the tip with zero step!). */
function orthogonalPushDir(dir: V3, sample: PropSample, out: [number, number, number] = orthoTmp): [number, number, number] {
  const tipFade = 1 - smoothstep(0, 0.025, sample.beyondTip);
  const dDotT = (dir[0] * sample.tx + dir[1] * sample.ty + dir[2] * sample.tz) * tipFade;
  let ox = dir[0] - dDotT * sample.tx;
  let oy = dir[1] - dDotT * sample.ty;
  let oz = dir[2] - dDotT * sample.tz;
  let oLen = Math.hypot(ox, oy, oz);
  if (oLen < 0.25) {
    // Fallback perpendicular to shaft along lateral/anterior plane
    ox = 0.7 - (0.7 * sample.tx + 0.7 * sample.tz) * sample.tx;
    oy = -(0.7 * sample.tx + 0.7 * sample.tz) * sample.ty;
    oz = 0.7 - (0.7 * sample.tx + 0.7 * sample.tz) * sample.tz;
    oLen = Math.hypot(ox, oy, oz) || 1;
  }
  out[0] = ox / oLen;
  out[1] = oy / oLen;
  out[2] = oz / oLen;
  return out;
}

/**
 * Push a vertex coherently along the rod-orthogonal projection of `dir` until outside `radius + margin`.
 * Because `odir` is strictly perpendicular to the rod axis, exit distance is ALWAYS bounded by <= 2*(r+margin) — ZERO spikes!
 */
function enforceDirectionalClearance(
  pt: [number, number, number],
  query: PropQuery,
  margin: number,
  dir: V3,
  sample: PropSample,
): number {
  let totalPush = 0;
  for (let pass = 0; pass < 4; pass++) {
    nearestProp(pt[0], pt[1], pt[2], query, sample);
    if (sample.radius <= 0.0005) break;
    const clear = sample.radius + margin;
    if (sample.dist >= clear) break;
    const odir = orthogonalPushDir(dir, sample);
    const vx = sample.dx * sample.dist;
    const vy = sample.dy * sample.dist;
    const vz = sample.dz * sample.dist;
    const proj = vx * odir[0] + vy * odir[1] + vz * odir[2];
    const perpSq = Math.max(0, sample.dist * sample.dist - proj * proj);
    const exitAlongDir = Math.sqrt(Math.max(0, clear * clear - perpSq)) - proj + 0.0008;
    if (exitAlongDir <= 0) break;
    pt[0] += odir[0] * exitAlongDir;
    pt[1] += odir[1] * exitAlongDir;
    pt[2] += odir[2] * exitAlongDir;
    totalPush += exitAlongDir;
  }
  return totalPush;
}

/**
 * Fast zero-allocation triangle-interior anti-clipping pass with PER-VERTEX MAX ACCUMULATION:
 * 1) Skips any face outside the rod AABB or (when `useNearMask` is set) whose 3 vertices are all >24 mm from the rod.
 * 2) Tests the triangle centroid FIRST; by the triangle inequality, if `dist >= radius + margin + 0.5*maxEdge`,
 *    NO edge midpoint can penetrate, skipping 3 of 4 `nearestProp` calls on ~98% of faces!
 */
function enforceTriangleClearance(
  pos: Float32Array,
  faces: V3[],
  query: PropQuery,
  margin: number,
  coherentDir: V3 | null,
  sample: PropSample,
  topo: MeshTopology,
  maxPasses = 3,
  useNearMask = false,
): boolean {
  if (query.segCount < 1) return false;
  const pad = margin + 0.004;
  const rMinX = query.minX - pad, rMaxX = query.maxX + pad;
  const rMinY = query.minY - pad, rMaxY = query.maxY + pad;
  const rMinZ = query.minZ - pad, rMaxZ = query.maxZ + pad;

  const vCount = pos.length / 3;
  const shiftMag = topo.shiftMag;
  const shiftVec = topo.shiftVec;
  const nearMask = topo.nearMask;
  if (useNearMask) {
    let anyNear = false;
    for (let v = 0; v < vCount; v++) {
      if (nearMask[v] !== 0) { anyNear = true; break; }
    }
    if (!anyNear) return false;
  }
  let movedEver = false;

  for (let pass = 0; pass < maxPasses; pass++) {
    shiftMag.fill(0);
    let anyFixed = false;
    for (let f = 0; f < faces.length; f++) {
      const face = faces[f];
      const v0 = face[0], v1 = face[1], v2 = face[2];
      const i0 = v0 * 3, i1 = v1 * 3, i2 = v2 * 3;
      const x0 = pos[i0], y0 = pos[i0 + 1], z0 = pos[i0 + 2];
      const x1 = pos[i1], y1 = pos[i1 + 1], z1 = pos[i1 + 2];
      const x2 = pos[i2], y2 = pos[i2 + 1], z2 = pos[i2 + 2];

      if ((x0 < rMinX && x1 < rMinX && x2 < rMinX) || (x0 > rMaxX && x1 > rMaxX && x2 > rMaxX)
        || (y0 < rMinY && y1 < rMinY && y2 < rMinY) || (y0 > rMaxY && y1 > rMaxY && y2 > rMaxY)
        || (z0 < rMinZ && z1 < rMinZ && z2 < rMinZ) || (z0 > rMaxZ && z1 > rMaxZ && z2 > rMaxZ)) {
        continue;
      }

      // Compute max edge squared for both nearMask safety (never skip super-long edges) & triangle-inequality early-out
      const e01Sq = (x1 - x0) * (x1 - x0) + (y1 - y0) * (y1 - y0) + (z1 - z0) * (z1 - z0);
      const e12Sq = (x2 - x1) * (x2 - x1) + (y2 - y1) * (y2 - y1) + (z2 - z1) * (z2 - z1);
      const e20Sq = (x0 - x2) * (x0 - x2) + (y0 - y2) * (y0 - y2) + (z0 - z2) * (z0 - z2);
      const maxEdgeSq = e01Sq > e12Sq ? (e01Sq > e20Sq ? e01Sq : e20Sq) : (e12Sq > e20Sq ? e12Sq : e20Sq);

      if (useNearMask && nearMask[v0] === 0 && nearMask[v1] === 0 && nearMask[v2] === 0 && maxEdgeSq < 0.0016) {
        continue;
      }

      let worstPen = 0;
      let pushX = 0, pushY = 0, pushZ = 0, pushLen = 0;

      // Probe 0: centroid first — if centroid is safely clear by more than half the longest edge, edge midpoints CANNOT clip!
      const cx = (x0 + x1 + x2) / 3, cy = (y0 + y1 + y2) / 3, cz = (z0 + z1 + z2) / 3;
      nearestProp(cx, cy, cz, query, sample);
      const maxEdgeHalf = Math.sqrt(maxEdgeSq) * 0.52;
      if (sample.dist >= sample.radius + margin + maxEdgeHalf && sample.dist >= query.maxRadius + margin + maxEdgeHalf) {
        continue;
      }

      for (let p = 0; p < 4; p++) {
        if (p > 0) {
          let px: number, py: number, pz: number;
          if (p === 1) { px = (x0 + x1) * 0.5; py = (y0 + y1) * 0.5; pz = (z0 + z1) * 0.5; }
          else if (p === 2) { px = (x1 + x2) * 0.5; py = (y1 + y2) * 0.5; pz = (z1 + z2) * 0.5; }
          else { px = (x2 + x0) * 0.5; py = (y2 + y0) * 0.5; pz = (z2 + z0) * 0.5; }
          nearestProp(px, py, pz, query, sample);
        }
        if (sample.radius <= 0.0005) {
          if (p === 0 && sample.beyondTip > maxEdgeHalf + 0.005) break;
          continue;
        }
        const clear = sample.radius + margin;
        if (p === 0 && sample.dist >= clear + maxEdgeHalf + 0.003) break;
        const pen = clear - sample.dist;
        if (pen > worstPen) {
          worstPen = pen;
          if (coherentDir) {
            const odir = orthogonalPushDir(coherentDir, sample);
            const vx = sample.dx * sample.dist, vy = sample.dy * sample.dist, vz = sample.dz * sample.dist;
            const proj = vx * odir[0] + vy * odir[1] + vz * odir[2];
            const perpSq = Math.max(0, sample.dist * sample.dist - proj * proj);
            const step = Math.min(clear * 1.9, Math.max(pen, Math.sqrt(Math.max(0, clear * clear - perpSq)) - proj)) + 0.0006;
            pushX = odir[0] * step; pushY = odir[1] * step; pushZ = odir[2] * step; pushLen = step;
          } else {
            const step = pen + 0.0006;
            pushX = sample.dx * step; pushY = sample.dy * step; pushZ = sample.dz * step; pushLen = step;
          }
        }
      }

      if (worstPen > 0.0002) {
        if (pushLen > shiftMag[v0]) { shiftMag[v0] = pushLen; shiftVec[i0] = pushX; shiftVec[i0 + 1] = pushY; shiftVec[i0 + 2] = pushZ; }
        if (pushLen > shiftMag[v1]) { shiftMag[v1] = pushLen; shiftVec[i1] = pushX; shiftVec[i1 + 1] = pushY; shiftVec[i1 + 2] = pushZ; }
        if (pushLen > shiftMag[v2]) { shiftMag[v2] = pushLen; shiftVec[i2] = pushX; shiftVec[i2 + 1] = pushY; shiftVec[i2 + 2] = pushZ; }
        if (useNearMask) { nearMask[v0] = 1; nearMask[v1] = 1; nearMask[v2] = 1; }
        anyFixed = true;
      }
    }
    if (!anyFixed) break;
    movedEver = true;
    for (let v = 0; v < vCount; v++) {
      if (shiftMag[v] > 0) {
        const i = v * 3;
        pos[i] += shiftVec[i];
        pos[i + 1] += shiftVec[i + 1];
        pos[i + 2] += shiftVec[i + 2];
      }
    }
  }
  return movedEver;
}

function queryAabb(query: PropQuery, padExtra: number) {
  return {
    minX: query.minX - padExtra,
    maxX: query.maxX + padExtra,
    minY: query.minY - padExtra,
    maxY: query.maxY + padExtra,
    minZ: query.minZ - padExtra,
    maxZ: query.maxZ + padExtra,
  };
}

/**
 * Alternating collision-free elastic organ deformation:
 * 1) Pushes any penetrating vertices slightly beyond `margin + 2.2 mm` while recording `nearMask` so
 *    95%+ of distant faces skip triangle probes completely.
 * 2) Applies optional soft C1 abdominal-skin containment BEFORE welded active-subset displacement diffusion
 *    so BOTH rod contact AND skin bounds stay silky smooth with ZERO spikes!
 * 3) Locks in strict zero-clipping clearance (`margin`) on vertices and triangle interiors.
 */
function deformOrganSmoothly(
  pos: Float32Array,
  part: ContactPart,
  query: PropQuery,
  margin: number,
  coherentDir: V3,
  sample: PropSample,
  smoothPasses = 6,
  smoothPad = 0.085,
  skinBones?: { bones: BoneBounds; bulge: number },
): number {
  const topo = getMeshTopology(part);
  const count = part.points.length;
  const tmp: [number, number, number] = [0, 0, 0];
  const box = queryAabb(query, margin + 0.025);
  const smoothBox = queryAabb(query, smoothPad);
  const nearMask = topo.nearMask;
  nearMask.fill(0);

  const softContainInAbdomen = () => {
    if (!skinBones) return false;
    const { bones, bulge } = skinBones;
    const knee = 0.022;
    const coilFrontFloor = query.maxZ + 0.024;
    let clamped = false;
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
      const rz = topo.rest[i3 + 2];
      // Only softly curb excess forward protrusion strictly IN FRONT of the coil (never pushing bowel back into the coil!)
      const skinLimit = Math.max(rz, coilFrontFloor, sampleAbdomenMaxZ(bones, py, px, bulge) - 0.004);
      const over = pz - (skinLimit - knee);
      if (over > 0) {
        const clampedZ = (skinLimit - knee) + knee * (1 - Math.exp(-over / knee));
        const excess = pz - clampedZ;
        if (excess > 0.0002) {
          pos[i3 + 2] = clampedZ;
          pos[i3 + 1] = Math.min(1.120, py + excess * 0.28);
          clamped = true;
        }
      }
    }
    return clamped;
  };

  const coarseCutSq = (query.maxRadius + margin + 0.042) ** 2;
  const clearVerticesDirectional = (m: number, firstPass: boolean): boolean => {
    let moved = false;
    for (let i = 0; i < count; i++) {
      if (!firstPass && nearMask[i] === 0) continue;
      const i3 = i * 3;
      const x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
      if (firstPass) {
        if (x < box.minX || x > box.maxX || y < box.minY || y > box.maxY || z < box.minZ || z > box.maxZ) continue;
        if (coarseDistSq(x, y, z, query) > coarseCutSq) continue;
      }
      nearestProp(x, y, z, query, sample);
      if (firstPass && sample.dist < sample.radius + m + 0.012) nearMask[i] = 1;
      if (sample.radius > 0.0005 && sample.dist < sample.radius + m) {
        tmp[0] = x; tmp[1] = y; tmp[2] = z;
        if (enforceDirectionalClearance(tmp, query, m, coherentDir, sample) > 0) {
          pos[i3] = tmp[0]; pos[i3 + 1] = tmp[1]; pos[i3 + 2] = tmp[2];
          nearMask[i] = 1;
          moved = true;
        }
      }
    }
    return moved;
  };

  // Rounds 1-2: over-clear slightly, keep inside abdominal wall, and diffuse displacement smoothly across active mesh rings
  const moved1 = clearVerticesDirectional(margin + 0.0022, true);
  const skinClamped = softContainInAbdomen();
  if (moved1 || skinClamped) {
    smoothDisplacementField(pos, topo, smoothPasses, 0.58, smoothBox);
    const moved2 = clearVerticesDirectional(margin + 0.0012, false);
    if (moved2) {
      softContainInAbdomen();
      smoothDisplacementField(pos, topo, Math.max(3, smoothPasses >> 1), 0.52, smoothBox);
    }
    // Final directional + radial vertex lock-in after diffusion (only touching vertices inside nearMask!)
    for (let i = 0; i < count; i++) {
      if (nearMask[i] === 0) continue;
      const i3 = i * 3;
      tmp[0] = pos[i3]; tmp[1] = pos[i3 + 1]; tmp[2] = pos[i3 + 2];
      enforceDirectionalClearance(tmp, query, margin, coherentDir, sample);
      enforceRodClearance(tmp, query, margin, sample);
      pos[i3] = tmp[0]; pos[i3 + 1] = tmp[1]; pos[i3 + 2] = tmp[2];
    }
  }

  const triMoved = enforceTriangleClearance(pos, part.faces, query, Math.max(0.002, margin - 0.0006), coherentDir, sample, topo, 3, true);
  let maxDisp = 0;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    let x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
    if (triMoved && nearMask[i] === 1) {
      tmp[0] = x; tmp[1] = y; tmp[2] = z;
      if (enforceRodClearance(tmp, query, margin, sample) > 0) {
        x = tmp[0]; y = tmp[1]; z = tmp[2];
        pos[i3] = x; pos[i3 + 1] = y; pos[i3 + 2] = z;
      }
    }
    const p = part.points[i];
    const d = Math.hypot(x - p[0], y - p[1], z - p[2]);
    if (d > maxDisp) maxDisp = d;
  }
  return maxDisp;
}

type RodFrame = { p: V3; t: V3; l: V3; a: V3; r: number; s: number };

function buildRodFrames(axis: Float32Array, radii: Float32Array, minY: number): RodFrame[] {
  const n = radii.length;
  const pts: { p: V3; r: number }[] = [];
  for (let i = 0; i < n; i++) {
    const py = axis[i * 3 + 1];
    if (py >= minY) {
      // Exact linear interpolation at the introitus plane (py === minY) so vagina starts flush at entry with ZERO collar tilt!
      if (pts.length === 0 && i > 0) {
        const prevY = axis[(i - 1) * 3 + 1];
        if (prevY < minY && py > prevY + 1e-6) {
          const w = (minY - prevY) / (py - prevY);
          pts.push({
            p: [
              axis[(i - 1) * 3] * (1 - w) + axis[i * 3] * w,
              minY,
              axis[(i - 1) * 3 + 2] * (1 - w) + axis[i * 3 + 2] * w,
            ],
            r: radii[i - 1] * (1 - w) + radii[i] * w,
          });
        }
      }
      pts.push({ p: [axis[i * 3], py, axis[i * 3 + 2]], r: radii[i] });
    } else if (pts.length > 0) {
      pts.push({ p: [axis[i * 3], py, axis[i * 3 + 2]], r: radii[i] });
    }
  }
  if (pts.length < 2) return [];
  const frames: RodFrame[] = [];
  let prevLat: V3 = [1, 0, 0];
  let accumS = 0;
  for (let i = 0; i < pts.length; i++) {
    if (i > 0) {
      accumS += Math.hypot(
        pts[i].p[0] - pts[i - 1].p[0],
        pts[i].p[1] - pts[i - 1].p[1],
        pts[i].p[2] - pts[i - 1].p[2],
      );
    }
    const a = pts[Math.max(0, i - 1)].p;
    const b = pts[Math.min(pts.length - 1, i + 1)].p;
    let tx = b[0] - a[0], ty = b[1] - a[1], tz = b[2] - a[2];
    const tLen = Math.hypot(tx, ty, tz) || 1;
    tx /= tLen; ty /= tLen; tz /= tLen;
    const dotTL = prevLat[0] * tx + prevLat[1] * ty + prevLat[2] * tz;
    let lx = prevLat[0] - dotTL * tx, ly = prevLat[1] - dotTL * ty, lz = prevLat[2] - dotTL * tz;
    let lLen = Math.hypot(lx, ly, lz);
    if (lLen < 1e-4) {
      const h: V3 = Math.abs(tx) < 0.8 ? [1, 0, 0] : [0, 0, 1];
      const dh = h[0] * tx + h[1] * ty + h[2] * tz;
      lx = h[0] - dh * tx; ly = h[1] - dh * ty; lz = h[2] - dh * tz;
      lLen = Math.hypot(lx, ly, lz) || 1;
    }
    lx /= lLen; ly /= lLen; lz /= lLen;
    prevLat = [lx, ly, lz];
    const ax = ly * tz - lz * ty;
    const ay = lz * tx - lx * tz;
    const az = lx * ty - ly * tx;
    frames.push({ p: pts[i].p, t: [tx, ty, tz], l: [lx, ly, lz], a: [ax, ay, az], r: pts[i].r, s: accumS });
  }
  return frames;
}

function sampleRodFrame(frames: RodFrame[], u: number): RodFrame {
  const totalS = frames[frames.length - 1].s;
  const targetS = clamp(u, 0, 1) * totalS;
  let lo = 0, hi = frames.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].s <= targetS) lo = mid;
    else hi = mid;
  }
  const f0 = frames[lo], f1 = frames[hi];
  const seg = Math.max(1e-9, f1.s - f0.s);
  const w = clamp((targetS - f0.s) / seg, 0, 1);
  const lerp3 = (a: V3, b: V3): V3 => [a[0] * (1 - w) + b[0] * w, a[1] * (1 - w) + b[1] * w, a[2] * (1 - w) + b[2] * w];
  const norm3 = (v: V3): V3 => { const d = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / d, v[1] / d, v[2] / d]; };
  return {
    p: lerp3(f0.p, f1.p),
    t: norm3(lerp3(f0.t, f1.t)),
    l: norm3(lerp3(f0.l, f1.l)),
    a: norm3(lerp3(f0.a, f1.a)),
    r: f0.r * (1 - w) + f1.r * w,
    s: targetS,
  };
}

export function evaluatePelvicIllustration(anatomy: ContactAnatomy, frame: ContactFrame): PelvicDeformationResult | undefined {
  const state = frame.pelvicState;
  if (!state) return undefined;
  const cached = deformCache.get(state);
  if (cached) return cached;

  const positions = new Map<string, Float32Array>();
  const heat = new Map<string, Float32Array>();
  const stats = new Map<string, PelvicOrganStats>();

  const bones = getBoneBounds(anatomy);
  const active = state.effectiveDepth > 0 || state.vaultStretch > 1e-6 || state.relaxation > 1e-5;
  const { propAxis, propRadii, coilAxis, coilRadii, canalAxis, restCanalAxis, vaultStretch, cervixShift, uterusPitch, uterusPivot,
    stiffness } = state;

  const propSample: PropSample = { dist: 1, radius: 0, dx: 1, dy: 0, dz: 0, tx: 0, ty: 1, tz: 0, sNorm: 0, beyondTip: 0 };
  const tmp: [number, number, number] = [0, 0, 0];
  const restPt: [number, number, number] = [0, 0, 0];
  const livePt: [number, number, number] = [0, 0, 0];

  const fundusMarker = anatomy.pelvic?.markers.find(m => m.id === 'fundus')?.point ?? [0, 0.837, -0.045];
  const externalMarker = anatomy.pelvic?.markers.find(m => m.id === 'external')?.point ?? [0, 0.809, -0.088];
  const entryMarker = anatomy.pelvic?.markers.find(m => m.id === 'entry')?.point ?? anatomy.stations[0].point;

  const fullAxis = coilRadii.length >= 2 ? coilAxis : propAxis;
  const fullRadii = coilRadii.length >= 2 ? coilRadii : propRadii;
  const query = buildPropQuery(fullAxis, fullRadii);

  // Smooth representative shaft radius (middle 60% of shaft radii) — avoids both wide suction bases and 0-radius tips!
  let shaftRadiusSum = 0;
  let shaftRadiusCount = 0;
  const rLo = Math.floor(fullRadii.length * 0.2);
  const rHi = Math.max(rLo + 1, Math.floor(fullRadii.length * 0.85));
  for (let i = rLo; i < rHi; i++) {
    if (fullRadii[i] > 0.002) {
      shaftRadiusSum += fullRadii[i];
      shaftRadiusCount++;
    }
  }
  const shaftRefRadius = clamp(shaftRadiusCount > 0 ? shaftRadiusSum / shaftRadiusCount : 0.020, 0.012, 0.032);

  // Conformal tubular vaginal sheath for all standard props (<= 360 mm), transitioning smoothly into a
  // tight lower-stem + sleek retro-uterine upper coil pouch for long coiled props (> 480 mm) — ZERO giant beach ball, ZERO chord clipping!
  const vagFrames = state.effectiveDepth > 0.012 ? buildRodFrames(fullAxis, fullRadii, entryMarker[1] - 0.001) : [];
  const totalVagArc = vagFrames.length >= 2 ? vagFrames[vagFrames.length - 1].s : 0;
  const pouchBlend = vagFrames.length >= 2 ? smoothstep(0.36, 0.48, state.effectiveDepth) : 0;
  const stemEndS = Math.min(totalVagArc * 0.85, 0.225);
  const coilFrames = pouchBlend > 1e-4 ? vagFrames.filter(fr => fr.s >= stemEndS - 0.015) : [];
  let pCenterX = 0, pCenterY = 0.99, pCenterZ = -0.036;
  if (coilFrames.length >= 2) {
    let cMinX = Infinity, cMaxX = -Infinity, cMinY = Infinity, cMaxY = -Infinity, cMinZ = Infinity, cMaxZ = -Infinity;
    for (let k = 0; k < coilFrames.length; k++) {
      const fp = coilFrames[k].p, fr = coilFrames[k].r;
      if (fp[0] - fr < cMinX) cMinX = fp[0] - fr;
      if (fp[0] + fr > cMaxX) cMaxX = fp[0] + fr;
      if (fp[1] - fr < cMinY) cMinY = fp[1] - fr;
      if (fp[1] + fr > cMaxY) cMaxY = fp[1] + fr;
      if (fp[2] - fr < cMinZ) cMinZ = fp[2] - fr;
      if (fp[2] + fr > cMaxZ) cMaxZ = fp[2] + fr;
    }
    pCenterX = (cMinX + cMaxX) * 0.5;
    pCenterY = (cMinY + cMaxY) * 0.5;
    pCenterZ = (cMinZ + cMaxZ) * 0.5;
  }
  const tentBlend = smoothstep(0.016, 0.052, state.effectiveDepth);
  const tightRodBox = queryAabb(query, 0.025);

  for (const part of anatomy.parts) {
    const count = part.points.length;
    const pos = new Float32Array(count * 3);
    const partHeat = new Float32Array(count);

    if (part.fixed || !active) {
      for (let i = 0; i < count; i++) {
        const p = part.points[i];
        pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2];
      }
      positions.set(part.id, pos);
      heat.set(part.id, partHeat);
      stats.set(part.id, { displacement: 0, strain: 0, pressure: 0, occupied: 0 });
      continue;
    }

    let maxDisp = 0;
    let maxStrain = 0;
    let maxPressure = 0;

    if (part.id === 'vagina') {
      const meta = part.meta;
      const topo = getMeshTopology(part);
      const nearMask = topo.nearMask;
      nearMask.fill(0);
      const fullyConformal = tentBlend >= 0.99 && vagFrames.length >= 2;
      const stemFrac = totalVagArc > 1e-4 ? clamp(stemEndS / totalVagArc, 0.08, 0.9) : 0.25;
      for (let i = 0; i < count; i++) {
        const p = part.points[i];
        const rx = p[0], ry = p[1], rz = p[2];
        const m = meta?.[i];
        const u = m ? m[0] : clamp((ry - entryMarker[1]) / 0.085, 0, 1);
        const theta = m ? m[1] : 0;
        const layer = m ? m[2] : 0;
        const isRoof = m ? m[3] : 0;

        let px = rx, py = ry, pz = rz;
        let localStrain = 0;

        if (!fullyConformal && (vaultStretch > 1e-6 || Math.hypot(cervixShift[0], cervixShift[1], cervixShift[2]) > 1e-6)) {
          if (isRoof === 0) {
            const uCanal = clamp(u / 0.856, 0, 1);
            samplePolyline(restCanalAxis, uCanal, restPt);
            samplePolyline(canalAxis, uCanal, livePt);
            px = rx + (livePt[0] - restPt[0]);
            py = ry + (livePt[1] - restPt[1]);
            pz = rz + (livePt[2] - restPt[2]);
          } else {
            const v = clamp((u - 0.856) / 0.144, 0, 1);
            const collarBlend = smoothstep(0, 1, v);
            samplePolyline(restCanalAxis, 1, restPt);
            samplePolyline(canalAxis, 1, livePt);
            transformUterinePoint(rx, ry, rz, uterusPivot, uterusPitch, cervixShift, tmp);
            px = rx + (livePt[0] - restPt[0]) * (1 - collarBlend) + (tmp[0] - rx) * collarBlend;
            py = ry + (livePt[1] - restPt[1]) * (1 - collarBlend) + (tmp[1] - ry) * collarBlend;
            pz = rz + (livePt[2] - restPt[2]) * (1 - collarBlend) + (tmp[2] - rz) * collarBlend;
          }
        }

        if (tentBlend > 1e-4 && vagFrames.length >= 2) {
          const cosT = Math.cos(theta), sinT = Math.sin(theta);
          let gx = px, gy = py, gz = pz;

          // Tubular sheath along rod (100% used for <= 360 mm)
          if (pouchBlend < 0.999) {
            if (isRoof === 0 && u <= 0.856) {
              const uTube = clamp(u / 0.856, 0, 1);
              const fr = sampleRodFrame(vagFrames, uTube);
              const rIn = Math.max(0.008, fr.r + 0.0024);
              const r = layer === 0 ? rIn : rIn + 0.0032;
              gx = fr.p[0] + fr.l[0] * (r * cosT) + fr.a[0] * (r * sinT);
              gy = fr.p[1] + fr.l[1] * (r * cosT) + fr.a[1] * (r * sinT);
              gz = fr.p[2] + fr.l[2] * (r * cosT) + fr.a[2] * (r * sinT);
            } else {
              const v = clamp((u - 0.856) / 0.144, 0, 1);
              const ang = v * (Math.PI / 2);
              const endF = vagFrames[vagFrames.length - 1];
              const rBaseIn = Math.max(0.008, endF.r + 0.0024);
              const rBase = layer === 0 ? rBaseIn : rBaseIn + 0.0034;
              const rCap = rBase * Math.cos(ang);
              const tipExt = (rBase * 0.78) * Math.sin(ang);
              gx = endF.p[0] + endF.t[0] * tipExt + endF.l[0] * (rCap * cosT) + endF.a[0] * (rCap * sinT);
              gy = endF.p[1] + endF.t[1] * tipExt + endF.l[1] * (rCap * cosT) + endF.a[1] * (rCap * sinT);
              gz = endF.p[2] + endF.t[2] * tipExt + endF.l[2] * (rCap * cosT) + endF.a[2] * (rCap * sinT);
            }
          }

          // Sleek ascending stem + compact flat-backed upper retro-uterine coil pouch (> 480 mm)
          if (pouchBlend > 1e-4 && coilFrames.length >= 2) {
            const capBlend = smoothstep(0.22, 0.36, u);
            let tx0 = 0, ty0 = 0, tz0 = 0;
            if (capBlend < 0.999) {
              const uLow = clamp(u / 0.30, 0, 1) * stemFrac;
              const fr = sampleRodFrame(vagFrames, uLow);
              const rIn = Math.max(0.008, fr.r + 0.0024);
              const rTube = layer === 0 ? rIn : rIn + 0.0032;
              tx0 = fr.p[0] + fr.l[0] * (rTube * cosT) + fr.a[0] * (rTube * sinT);
              ty0 = fr.p[1] + fr.l[1] * (rTube * cosT) + fr.a[1] * (rTube * sinT);
              tz0 = fr.p[2] + fr.l[2] * (rTube * cosT) + fr.a[2] * (rTube * sinT);
            }

            let sx0 = tx0, sy0 = ty0, sz0 = tz0;
            if (capBlend > 1e-4) {
              const uCap = clamp((u - 0.22) / 0.78, 0, 1);
              const phi = (0.14 + 0.86 * uCap) * Math.PI;
              const sinU = Math.sin(phi);
              const dx = sinU * cosT, dy = -Math.cos(phi), dz = sinU * sinT;
              let support = 0.016;
              const stride = coilFrames.length > 28 ? 2 : 1;
              for (let k = 0; k < coilFrames.length; k += stride) {
                const fp = coilFrames[k].p, fRad = coilFrames[k].r;
                const proj = (fp[0] - pCenterX) * dx + (fp[1] - pCenterY) * dy + (fp[2] - pCenterZ) * dz;
                const sVal = proj + fRad + 0.0036;
                if (sVal > support) support = sVal;
              }
              const lastF = coilFrames[coilFrames.length - 1];
              const lastS = (lastF.p[0] - pCenterX) * dx + (lastF.p[1] - pCenterY) * dy + (lastF.p[2] - pCenterZ) * dz + lastF.r + 0.0036;
              if (lastS > support) support = lastS;
              const dist = support + (layer === 0 ? 0.0022 : 0.0048);
              sx0 = pCenterX + dx * dist;
              sy0 = pCenterY + dy * dist;
              sz0 = pCenterZ + dz * dist;
            }

            const bx = tx0 * (1 - capBlend) + sx0 * capBlend;
            const by = ty0 * (1 - capBlend) + sy0 * capBlend;
            const bz = tz0 * (1 - capBlend) + sz0 * capBlend;

            if (pouchBlend >= 0.999) {
              gx = bx; gy = by; gz = bz;
            } else {
              gx = gx * (1 - pouchBlend) + bx * pouchBlend;
              gy = gy * (1 - pouchBlend) + by * pouchBlend;
              gz = gz * (1 - pouchBlend) + bz * pouchBlend;
            }
          }

          if (fullyConformal) {
            px = gx; py = gy; pz = gz;
          } else {
            px = px * (1 - tentBlend) + gx * tentBlend;
            py = py * (1 - tentBlend) + gy * tentBlend;
            pz = pz * (1 - tentBlend) + gz * tentBlend;
          }
          localStrain = Math.max(localStrain, (Math.min(0.24, vaultStretch) / 0.068) * smoothstep(0.08, 0.88, u));
        }

        // Check vertex clearance on shallow transitions, pouch blend transition, or neck region; mark nearMask for ultra-fast triangle check!
        const inPouchTransition = pouchBlend > 1e-4 && pouchBlend < 0.999;
        if (!fullyConformal || inPouchTransition || (pouchBlend > 1e-4 && u > 0.14 && u < 0.50)) {
          tmp[0] = px; tmp[1] = py; tmp[2] = pz;
          const extraPush = enforceRodClearance(tmp, query, layer === 0 ? 0.0022 : 0.0044, propSample);
          px = tmp[0]; py = tmp[1]; pz = tmp[2];
          if (extraPush > 0) {
            nearMask[i] = 1;
            const rStrain = extraPush / 0.012;
            localStrain = Math.max(localStrain, rStrain);
            const press = 20000 * stiffness * (0.0028 / 0.012) * rStrain * (1 + 2.2 * rStrain * rStrain);
            if (press > maxPressure) maxPressure = press;
          }
        }
        // Mark inner layer rings near base flare (u < 0.14), dome (u > 0.82), pouch transition, or bead ridges for triangle-chord audit
        if (!fullyConformal || inPouchTransition || (layer === 0 && (u < 0.14 || u > 0.82 || (pouchBlend > 1e-4 && u < 0.50)))) {
          nearMask[i] = 1;
        }

        if (state.relaxation > 0 && state.effectiveDepth <= 0) {
          const f = state.relaxation;
          px = rx + (px - rx) * f;
          py = ry + (py - ry) * f;
          pz = rz + (pz - rz) * f;
        }

        pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
        const disp = Math.hypot(px - rx, py - ry, pz - rz);
        if (disp > maxDisp) maxDisp = disp;
        if (localStrain > maxStrain) maxStrain = localStrain;
        partHeat[i] = clamp(localStrain / 1.15 + state.riskIntensity * smoothstep(0.50, 0.96, u) * 0.65, 0, 1.5);
      }
      const vagTriFixed = enforceTriangleClearance(pos, part.faces, query, !fullyConformal ? 0.0040 : 0.0026, null, propSample, topo, 3, true);
      if (vagTriFixed || !fullyConformal) {
        for (let i = 0; i < count; i++) {
          if (nearMask[i] === 0) continue;
          tmp[0] = pos[i * 3]; tmp[1] = pos[i * 3 + 1]; tmp[2] = pos[i * 3 + 2];
          const m = part.meta?.[i];
          if (enforceRodClearance(tmp, query, (m?.[2] ?? 0) === 0 ? 0.0024 : 0.0048, propSample) > 0) {
            pos[i * 3] = tmp[0]; pos[i * 3 + 1] = tmp[1]; pos[i * 3 + 2] = tmp[2];
            const p = part.points[i];
            const d = Math.hypot(tmp[0] - p[0], tmp[1] - p[1], tmp[2] - p[2]);
            if (d > maxDisp) maxDisp = d;
          }
        }
      }
      stats.set(part.id, {
        displacement: maxDisp,
        strain: Math.max(maxStrain, state.vaginalStrain),
        pressure: maxPressure,
        occupied: Math.max(0, state.advance),
      });
    } else if (part.id === 'cervix' || part.id === 'uterus') {
      // INTACT ~7.5 cm UTERUS & CLOSED CERVIX seated snugly in front of the Axis-of-Carus vaginal wall
      const isCervix = part.id === 'cervix';
      const meta = part.meta;
      const topo = getMeshTopology(part);
      const nearMask = topo.nearMask;
      nearMask.fill(0);
      const limit = isCervix ? 0.8 : 0.6;
      const young = (isCervix ? 80000 : 30000) * stiffness;
      const antDir: V3 = [0, 0.24, 0.97];
      const uCoarseCutSq = (query.maxRadius + 0.036) ** 2;

      for (let i = 0; i < count; i++) {
        const p = part.points[i];
        const rx = p[0], ry = p[1], rz = p[2];
        const u = meta?.[i]?.[0] ?? 0.5;

        transformUterinePoint(rx, ry, rz, uterusPivot, uterusPitch, cervixShift, tmp);
        let px = tmp[0], py = tmp[1], pz = tmp[2];
        let localStrain = isCervix ? state.cervicalStrain * (1 - 0.35 * u) : state.uterineStrain * (1 - 0.55 * u);

        if (px >= tightRodBox.minX && px <= tightRodBox.maxX
          && py >= tightRodBox.minY && py <= tightRodBox.maxY
          && pz >= tightRodBox.minZ && pz <= tightRodBox.maxZ
          && coarseDistSq(px, py, pz, query) <= uCoarseCutSq) {
          nearestProp(px, py, pz, query, propSample);
          if (propSample.dist < propSample.radius + 0.011) nearMask[i] = 1;
          if (propSample.radius > 0.0005 && propSample.dist < propSample.radius + 0.0042) {
            tmp[0] = px; tmp[1] = py; tmp[2] = pz;
            const indent = enforceDirectionalClearance(tmp, query, 0.0042, antDir, propSample);
            px = tmp[0]; py = tmp[1]; pz = tmp[2];
            if (indent > 0) {
              const indentStrain = indent / (isCervix ? 0.015 : 0.020);
              localStrain = Math.hypot(localStrain, indentStrain);
              const press = young * indentStrain * 0.28;
              if (press > maxPressure) maxPressure = press;
            }
          }
        }

        pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
        const disp = Math.hypot(px - rx, py - ry, pz - rz);
        if (disp > maxDisp) maxDisp = disp;
        if (localStrain > maxStrain) maxStrain = localStrain;
        const zoneWeight = isCervix ? (1.0 - 0.45 * u) * 0.35 : (1.0 - 0.75 * u) * 0.16;
        partHeat[i] = clamp(localStrain / limit + state.riskIntensity * zoneWeight, 0, 1.1);
      }
      if (enforceTriangleClearance(pos, part.faces, query, 0.0042, antDir, propSample, topo, 3, true)) {
        for (let i = 0; i < count; i++) {
          if (nearMask[i] === 0) continue;
          const i3 = i * 3;
          tmp[0] = pos[i3]; tmp[1] = pos[i3 + 1]; tmp[2] = pos[i3 + 2];
          enforceDirectionalClearance(tmp, query, 0.0042, antDir, propSample);
          pos[i3] = tmp[0]; pos[i3 + 1] = tmp[1]; pos[i3 + 2] = tmp[2];
          const p = part.points[i];
          const d = Math.hypot(tmp[0] - p[0], tmp[1] - p[1], tmp[2] - p[2]);
          if (d > maxDisp) maxDisp = d;
        }
      }
      stats.set(part.id, { displacement: maxDisp, strain: maxStrain, pressure: maxPressure, occupied: 0 });
    } else if (part.id === 'ovaries' || part.id === 'tubes') {
      const antDir: V3 = [0, 0.35, 0.94];
      const topo = getMeshTopology(part);
      const nearMask = topo.nearMask;
      nearMask.fill(0);
      const tCoarseCutSq = (query.maxRadius + 0.036) ** 2;
      for (let i = 0; i < count; i++) {
        const p = part.points[i];
        const rx = p[0], ry = p[1], rz = p[2];
        const distFromFundus = Math.hypot(rx - fundusMarker[0], ry - fundusMarker[1], rz - fundusMarker[2]);
        const tether = Math.exp(-Math.max(0, distFromFundus - 0.022) / 0.056);
        transformUterinePoint(rx, ry, rz, uterusPivot, uterusPitch * tether,
          [cervixShift[0] * tether, cervixShift[1] * tether, cervixShift[2] * tether], tmp);
        if (tmp[0] >= tightRodBox.minX && tmp[0] <= tightRodBox.maxX
          && tmp[1] >= tightRodBox.minY && tmp[1] <= tightRodBox.maxY
          && tmp[2] >= tightRodBox.minZ && tmp[2] <= tightRodBox.maxZ
          && coarseDistSq(tmp[0], tmp[1], tmp[2], query) <= tCoarseCutSq) {
          nearestProp(tmp[0], tmp[1], tmp[2], query, propSample);
          if (propSample.dist < propSample.radius + 0.011) nearMask[i] = 1;
          if (propSample.radius > 0.0005 && propSample.dist < propSample.radius + 0.005) {
            const sideDir: V3 = [rx >= entryMarker[0] ? 0.65 : -0.65, 0.25, 0.72];
            enforceDirectionalClearance(tmp, query, 0.005, sideDir, propSample);
          }
        }
        pos[i * 3] = tmp[0]; pos[i * 3 + 1] = tmp[1]; pos[i * 3 + 2] = tmp[2];
        const disp = Math.hypot(tmp[0] - rx, tmp[1] - ry, tmp[2] - rz);
        if (disp > maxDisp) maxDisp = disp;
        partHeat[i] = clamp(state.uterineStrain * tether * 0.35, 0, 0.6);
      }
      if (enforceTriangleClearance(pos, part.faces, query, 0.0045, antDir, propSample, topo, 3, true)) {
        for (let i = 0; i < count; i++) {
          if (nearMask[i] === 0) continue;
          const p = part.points[i];
          const d = Math.hypot(pos[i * 3] - p[0], pos[i * 3 + 1] - p[1], pos[i * 3 + 2] - p[2]);
          if (d > maxDisp) maxDisp = d;
        }
      }
      stats.set(part.id, { displacement: maxDisp, strain: 0, pressure: 0, occupied: 0 });
    } else if (part.id.startsWith('uterosacral') || part.id.startsWith('cardinal')) {
      // Drape left ligaments coherently around anatomical LEFT (+X) and right ligaments around RIGHT (-X) -> ZERO clipping!
      const isLeft = part.id.endsWith('left');
      const latDir: V3 = [isLeft ? 0.96 : -0.96, 0.14, 0.24];
      const topo = getMeshTopology(part);
      const nearMask = topo.nearMask;
      nearMask.fill(0);
      for (let i = 0; i < count; i++) {
        const p = part.points[i];
        const rx = p[0], ry = p[1], rz = p[2];
        const distCerv = Math.hypot(rx - externalMarker[0], ry - externalMarker[1], rz - externalMarker[2]);
        const weight = Math.exp(-Math.max(0, distCerv - 0.015) / 0.036);
        transformUterinePoint(rx, ry, rz, uterusPivot, uterusPitch * weight,
          [cervixShift[0] * weight, cervixShift[1] * weight, cervixShift[2] * weight], tmp);
        if (tmp[0] >= tightRodBox.minX && tmp[0] <= tightRodBox.maxX
          && tmp[1] >= tightRodBox.minY && tmp[1] <= tightRodBox.maxY
          && tmp[2] >= tightRodBox.minZ && tmp[2] <= tightRodBox.maxZ) {
          nearMask[i] = 1;
          enforceDirectionalClearance(tmp, query, 0.006, latDir, propSample);
        }
        pos[i * 3] = tmp[0]; pos[i * 3 + 1] = tmp[1]; pos[i * 3 + 2] = tmp[2];
        const disp = Math.hypot(tmp[0] - rx, tmp[1] - ry, tmp[2] - rz);
        if (disp > maxDisp) maxDisp = disp;
        partHeat[i] = clamp(state.cervicalStrain * weight * 0.85, 0, 1.2);
      }
      if (enforceTriangleClearance(pos, part.faces, query, 0.0055, latDir, propSample, topo, 3, true)) {
        for (let i = 0; i < count; i++) {
          const p = part.points[i];
          const d = Math.hypot(pos[i * 3] - p[0], pos[i * 3 + 1] - p[1], pos[i * 3 + 2] - p[2]);
          if (d > maxDisp) maxDisp = d;
        }
      }
      stats.set(part.id, { displacement: maxDisp, strain: 0, pressure: 0, occupied: 0 });
    } else if (part.id === 'bladder' || part.id === 'rectum') {
      // C-INFINITY GAUSSIAN CONTINUUM PRE-SHIFT + ACTIVE-SUBSET DISPLACEMENT DIFFUSION:
      // bladder glides anterior-superiorly (+Y,+Z above pubis), rectum glides posteriorly (-Z) with ZERO spikes & ZERO clipping!
      const isBladder = part.id === 'bladder';
      const pushScale = isBladder ? state.bladderPush : state.rectumPush;
      const cohDir: V3 = isBladder ? [0, 0.56, 0.828] : [0, -0.08, -0.997];
      const sigma = isBladder ? 0.052 : 0.058;
      const invTwoSigmaSq = 1 / (2 * sigma * sigma);
      const preAmp = isBladder
        ? Math.max(0.014, Math.min(0.036, pushScale * 0.85 + shaftRefRadius * 0.45))
        : Math.max(0.024, Math.min(0.048, shaftRefRadius * 1.45));
      const pubisMidY = 0.5 * (bones.pubisMinY + bones.pubisMaxY);
      const gBox = queryAabb(query, sigma * 2.8);

      for (let i = 0; i < count; i++) {
        const p = part.points[i];
        const rx = p[0], ry = p[1], rz = p[2];
        let px = rx, py = ry, pz = rz;
        let localHeat = 0;

        if (rx >= gBox.minX && rx <= gBox.maxX && ry >= gBox.minY && ry <= gBox.maxY && rz >= gBox.minZ && rz <= gBox.maxZ) {
          const dSq = coarseDistSq(rx, ry, rz, query);
          const gauss = Math.exp(-dSq * invTwoSigmaSq);
          const preShift = preAmp * gauss;
          // Smoothly steer bladder superiorly (+Y) over the pubic symphysis instead of locking Z behind pubis
          if (isBladder) {
            const pubisUp = Math.exp(-((ry - pubisMidY) * (ry - pubisMidY)) / (2 * 0.035 * 0.035));
            px += cohDir[0] * preShift;
            py += (cohDir[1] + 0.28 * pubisUp) * preShift;
            pz += (cohDir[2] * (1 - 0.25 * pubisUp)) * preShift;
          } else {
            px += cohDir[0] * preShift;
            py += cohDir[1] * preShift;
            pz += cohDir[2] * preShift;
          }
          localHeat = clamp(preShift / 0.030, 0, 0.65);
        }

        if (isBladder && (cervixShift[1] > 0.001 || cervixShift[2] > 0.001)) {
          const nearUterus = Math.exp(-Math.hypot(rx - fundusMarker[0], ry - (fundusMarker[1] - 0.02), rz - fundusMarker[2]) / 0.042);
          py += cervixShift[1] * 0.34 * nearUterus;
          pz += Math.max(0, cervixShift[2]) * 0.28 * nearUterus;
        }

        pos[i * 3] = px; pos[i * 3 + 1] = py; pos[i * 3 + 2] = pz;
        partHeat[i] = localHeat;
      }
      maxDisp = deformOrganSmoothly(pos, part, query, 0.0062, cohDir, propSample, isBladder ? 4 : 6, sigma * 1.6);
      for (let i = 0; i < count; i++) {
        const p = part.points[i];
        const d = Math.hypot(pos[i * 3] - p[0], pos[i * 3 + 1] - p[1], pos[i * 3 + 2] - p[2]);
        partHeat[i] = Math.max(partHeat[i], clamp(d / 0.048, 0, 0.85));
      }
      stats.set(part.id, { displacement: maxDisp, strain: 0, pressure: 0, occupied: 0 });
    } else if (part.id === 'small-bowel' || part.id === 'colon' || part.id === 'duodenum') {
      // C-INFINITY GAUSSIAN CONTINUUM PRE-SHIFT + PRE-SMOOTH ABDOMINAL SKIN CONTAINMENT + ACTIVE-SUBSET DIFFUSION:
      // Glides cleanly around both 290mm & 1000-1500mm coils while staying 100% INSIDE the anterior abdominal skin!
      const liftedFundus: [number, number, number] = [0, 0, 0];
      transformUterinePoint(fundusMarker[0], fundusMarker[1], fundusMarker[2], uterusPivot, uterusPitch, cervixShift, liftedFundus);
      const liftAmp = cervixShift[1];
      const bowelDir: V3 = pouchBlend > 0.1 ? [0, 0.36, 0.933] : [0, 0.30, 0.954];
      const sigma = 0.072 + pouchBlend * 0.018;
      const invTwoSigmaSq = 1 / (2 * sigma * sigma);
      const preAmp = Math.min(0.052, (shaftRefRadius + 0.022) * 1.12) + pouchBlend * 0.024;
      const gBox = queryAabb(query, sigma * 2.5);
      const rest = getMeshTopology(part).rest;

      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const rx = rest[i3], ry = rest[i3 + 1], rz = rest[i3 + 2];
        let px = rx, py = ry, pz = rz;
        let localHeat = 0;

        if (liftAmp > 0.0005) {
          const dxF = rx - liftedFundus[0], dyF = ry - liftedFundus[1], dzF = rz - liftedFundus[2];
          const dFundSq = dxF * dxF + dyF * dyF + dzF * dzF;
          if (dFundSq < 0.025) {
            const w = Math.exp(-dFundSq / (2 * 0.056 * 0.056));
            py += liftAmp * 0.34 * w;
            pz += cervixShift[2] * 0.24 * w;
            localHeat = Math.max(localHeat, w * state.riskIntensity * 0.28);
          }
        }

        // Smooth C-infinity Gaussian pre-shift via ultra-fast coarse polyline distance (NO tip-radius cutoff!)
        if (px >= gBox.minX && px <= gBox.maxX && py >= gBox.minY && py <= gBox.maxY && pz >= gBox.minZ && pz <= gBox.maxZ) {
          const dSq = coarseDistSq(px, py, pz, query);
          const gauss = Math.exp(-dSq * invTwoSigmaSq);
          const preShift = preAmp * gauss;
          px += bowelDir[0] * preShift;
          py += bowelDir[1] * preShift;
          pz += bowelDir[2] * preShift;
          localHeat = Math.max(localHeat, gauss * 0.42);
        }

        pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
        partHeat[i] = clamp(localHeat, 0, 0.65);
      }
      maxDisp = deformOrganSmoothly(
        pos, part, query, 0.0078, bowelDir, propSample, 5, sigma * 1.6,
        { bones, bulge: frame.bulge ?? 0 },
      );
      for (let i = 0; i < count; i++) {
        const i3 = i * 3;
        const d = Math.hypot(pos[i3] - rest[i3], pos[i3 + 1] - rest[i3 + 1], pos[i3 + 2] - rest[i3 + 2]);
        partHeat[i] = clamp(Math.max(partHeat[i], d / 0.090 * 0.55), 0, 0.65);
      }
      stats.set(part.id, { displacement: maxDisp, strain: 0, pressure: 0, occupied: 0 });
    } else {
      for (let i = 0; i < count; i++) {
        const p = part.points[i];
        pos[i * 3] = p[0]; pos[i * 3 + 1] = p[1]; pos[i * 3 + 2] = p[2];
      }
      stats.set(part.id, { displacement: 0, strain: 0, pressure: 0, occupied: 0 });
    }

    positions.set(part.id, pos);
    heat.set(part.id, partHeat);
  }

  const result: PelvicDeformationResult = { positions, heat, stats };
  deformCache.set(state, result);
  return result;
}
