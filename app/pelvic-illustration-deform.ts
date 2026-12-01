import type { ContactAnatomy, ContactFrame, ContactPart, PelvicIllustrationState, V3 } from './contact-types.ts';
import {
  buildPropQuery,
  buildRodFrames,
  clamp,
  coarseDistSq,
  deformOrganSmoothly,
  enforceDirectionalClearance,
  enforceRodClearance,
  enforceTriangleClearance,
  getBoneBounds,
  getMeshTopology,
  nearestProp,
  queryAabb,
  samplePolyline,
  sampleRodFrame,
  smoothstep,
  type Aabb3,
  type BoneBounds,
  type PropQuery,
  type PropSample,
  type RodFrame,
} from './pelvic-illustration-mesh.ts';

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

type FrameContext = {
  state: PelvicIllustrationState;
  bulge: number;
  bones: BoneBounds;
  query: PropQuery;
  tightRodBox: Aabb3;
  shaftRefRadius: number;
  vagFrames: RodFrame[];
  coilFrames: RodFrame[];
  totalVagArc: number;
  stemEndS: number;
  pouchBlend: number;
  pCenter: V3;
  tentBlend: number;
  fundusMarker: V3;
  externalMarker: V3;
  entryMarker: V3;
  sample: PropSample;
};

const deformCache = new WeakMap<PelvicIllustrationState, PelvicDeformationResult>();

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

function deformVagina(part: ContactPart, pos: Float32Array, partHeat: Float32Array, ctx: FrameContext): PelvicOrganStats {
  const { state, query, vagFrames, coilFrames, totalVagArc, stemEndS, pouchBlend, pCenter, tentBlend, entryMarker, sample } = ctx;
  const { canalAxis, restCanalAxis, vaultStretch, cervixShift, uterusPitch, uterusPivot, stiffness } = state;
  const count = part.points.length;
  const meta = part.meta;
  const topo = getMeshTopology(part);
  const { rest, nearMask } = topo;
  nearMask.fill(0);

  const tmp: [number, number, number] = [0, 0, 0];
  const restPt: [number, number, number] = [0, 0, 0];
  const livePt: [number, number, number] = [0, 0, 0];
  const fullyConformal = tentBlend >= 0.99 && vagFrames.length >= 2;
  const inPouchTransition = pouchBlend > 1e-4 && pouchBlend < 0.999;
  const stemFrac = totalVagArc > 1e-4 ? clamp(stemEndS / totalVagArc, 0.08, 0.9) : 0.25;
  const [pCenterX, pCenterY, pCenterZ] = pCenter;

  let maxDisp = 0;
  let maxStrain = 0;
  let maxPressure = 0;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const rx = rest[i3], ry = rest[i3 + 1], rz = rest[i3 + 2];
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

      // Conformal tubular sheath for standard props (<= 360 mm)
      if (pouchBlend < 0.999) {
        if (isRoof === 0 && u <= 0.856) {
          const fr = sampleRodFrame(vagFrames, clamp(u / 0.856, 0, 1));
          const rIn = Math.max(0.008, fr.r + 0.0024);
          const r = layer === 0 ? rIn : rIn + 0.0032;
          gx = fr.p[0] + fr.l[0] * (r * cosT) + fr.a[0] * (r * sinT);
          gy = fr.p[1] + fr.l[1] * (r * cosT) + fr.a[1] * (r * sinT);
          gz = fr.p[2] + fr.l[2] * (r * cosT) + fr.a[2] * (r * sinT);
        } else {
          const ang = clamp((u - 0.856) / 0.144, 0, 1) * (Math.PI / 2);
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

      // Sleek ascending stem + compact flat-backed retro-uterine coil pouch (> 480 mm)
      if (pouchBlend > 1e-4 && coilFrames.length >= 2) {
        const capBlend = smoothstep(0.22, 0.36, u);
        let tx0 = 0, ty0 = 0, tz0 = 0;
        if (capBlend < 0.999) {
          const fr = sampleRodFrame(vagFrames, clamp(u / 0.30, 0, 1) * stemFrac);
          const rIn = Math.max(0.008, fr.r + 0.0024);
          const rTube = layer === 0 ? rIn : rIn + 0.0032;
          tx0 = fr.p[0] + fr.l[0] * (rTube * cosT) + fr.a[0] * (rTube * sinT);
          ty0 = fr.p[1] + fr.l[1] * (rTube * cosT) + fr.a[1] * (rTube * sinT);
          tz0 = fr.p[2] + fr.l[2] * (rTube * cosT) + fr.a[2] * (rTube * sinT);
        }

        let sx0 = tx0, sy0 = ty0, sz0 = tz0;
        if (capBlend > 1e-4) {
          const phi = (0.14 + 0.86 * clamp((u - 0.22) / 0.78, 0, 1)) * Math.PI;
          const sinU = Math.sin(phi);
          const dx = sinU * cosT, dy = -Math.cos(phi), dz = sinU * sinT;
          let support = 0.016;
          const stride = coilFrames.length > 28 ? 2 : 1;
          for (let k = 0; k < coilFrames.length; k += stride) {
            const fp = coilFrames[k].p;
            const sVal = (fp[0] - pCenterX) * dx + (fp[1] - pCenterY) * dy + (fp[2] - pCenterZ) * dz + coilFrames[k].r + 0.0036;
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

    if (!fullyConformal || inPouchTransition || (pouchBlend > 1e-4 && u > 0.14 && u < 0.50)) {
      tmp[0] = px; tmp[1] = py; tmp[2] = pz;
      const extraPush = enforceRodClearance(tmp, query, layer === 0 ? 0.0022 : 0.0044, sample);
      px = tmp[0]; py = tmp[1]; pz = tmp[2];
      if (extraPush > 0) {
        nearMask[i] = 1;
        const rStrain = extraPush / 0.012;
        localStrain = Math.max(localStrain, rStrain);
        const press = 20000 * stiffness * (0.0028 / 0.012) * rStrain * (1 + 2.2 * rStrain * rStrain);
        if (press > maxPressure) maxPressure = press;
      }
    }
    if (!fullyConformal || inPouchTransition || (layer === 0 && (u < 0.14 || u > 0.82 || (pouchBlend > 1e-4 && u < 0.50)))) {
      nearMask[i] = 1;
    }

    if (state.relaxation > 0 && state.effectiveDepth <= 0) {
      const f = state.relaxation;
      px = rx + (px - rx) * f;
      py = ry + (py - ry) * f;
      pz = rz + (pz - rz) * f;
    }

    pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
    const disp = Math.hypot(px - rx, py - ry, pz - rz);
    if (disp > maxDisp) maxDisp = disp;
    if (localStrain > maxStrain) maxStrain = localStrain;
    partHeat[i] = clamp(localStrain / 1.15 + state.riskIntensity * smoothstep(0.50, 0.96, u) * 0.65, 0, 1.5);
  }

  const vagTriFixed = enforceTriangleClearance(pos, part.faces, query, !fullyConformal ? 0.0040 : 0.0026, null, sample, topo, 3, true);
  if (vagTriFixed || !fullyConformal) {
    for (let i = 0; i < count; i++) {
      if (nearMask[i] === 0) continue;
      const i3 = i * 3;
      tmp[0] = pos[i3]; tmp[1] = pos[i3 + 1]; tmp[2] = pos[i3 + 2];
      const m = meta?.[i];
      if (enforceRodClearance(tmp, query, (m?.[2] ?? 0) === 0 ? 0.0024 : 0.0048, sample) > 0) {
        pos[i3] = tmp[0]; pos[i3 + 1] = tmp[1]; pos[i3 + 2] = tmp[2];
        const d = Math.hypot(tmp[0] - rest[i3], tmp[1] - rest[i3 + 1], tmp[2] - rest[i3 + 2]);
        if (d > maxDisp) maxDisp = d;
      }
    }
  }
  return {
    displacement: maxDisp,
    strain: Math.max(maxStrain, state.vaginalStrain),
    pressure: maxPressure,
    occupied: Math.max(0, state.advance),
  };
}

function deformUterusOrCervix(part: ContactPart, pos: Float32Array, partHeat: Float32Array, ctx: FrameContext): PelvicOrganStats {
  const { state, query, tightRodBox, sample } = ctx;
  const { cervixShift, uterusPitch, uterusPivot, stiffness } = state;
  const isCervix = part.id === 'cervix';
  const count = part.points.length;
  const meta = part.meta;
  const topo = getMeshTopology(part);
  const { rest, nearMask } = topo;
  nearMask.fill(0);

  const limit = isCervix ? 0.8 : 0.6;
  const young = (isCervix ? 80000 : 30000) * stiffness;
  const antDir: V3 = [0, 0.24, 0.97];
  const coarseCutSq = (query.maxRadius + 0.036) ** 2;
  const tmp: [number, number, number] = [0, 0, 0];

  let maxDisp = 0, maxStrain = 0, maxPressure = 0;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const rx = rest[i3], ry = rest[i3 + 1], rz = rest[i3 + 2];
    const u = meta?.[i]?.[0] ?? 0.5;

    transformUterinePoint(rx, ry, rz, uterusPivot, uterusPitch, cervixShift, tmp);
    let px = tmp[0], py = tmp[1], pz = tmp[2];
    let localStrain = isCervix ? state.cervicalStrain * (1 - 0.35 * u) : state.uterineStrain * (1 - 0.55 * u);

    if (px >= tightRodBox.minX && px <= tightRodBox.maxX
      && py >= tightRodBox.minY && py <= tightRodBox.maxY
      && pz >= tightRodBox.minZ && pz <= tightRodBox.maxZ
      && coarseDistSq(px, py, pz, query) <= coarseCutSq) {
      nearestProp(px, py, pz, query, sample);
      if (sample.dist < sample.radius + 0.011) nearMask[i] = 1;
      if (sample.radius > 0.0005 && sample.dist < sample.radius + 0.0042) {
        tmp[0] = px; tmp[1] = py; tmp[2] = pz;
        const indent = enforceDirectionalClearance(tmp, query, 0.0042, antDir, sample);
        px = tmp[0]; py = tmp[1]; pz = tmp[2];
        if (indent > 0) {
          const indentStrain = indent / (isCervix ? 0.015 : 0.020);
          localStrain = Math.hypot(localStrain, indentStrain);
          const press = young * indentStrain * 0.28;
          if (press > maxPressure) maxPressure = press;
        }
      }
    }

    pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
    const disp = Math.hypot(px - rx, py - ry, pz - rz);
    if (disp > maxDisp) maxDisp = disp;
    if (localStrain > maxStrain) maxStrain = localStrain;
    const zoneWeight = isCervix ? (1.0 - 0.45 * u) * 0.35 : (1.0 - 0.75 * u) * 0.16;
    partHeat[i] = clamp(localStrain / limit + state.riskIntensity * zoneWeight, 0, 1.1);
  }

  if (enforceTriangleClearance(pos, part.faces, query, 0.0042, antDir, sample, topo, 3, true)) {
    for (let i = 0; i < count; i++) {
      if (nearMask[i] === 0) continue;
      const i3 = i * 3;
      tmp[0] = pos[i3]; tmp[1] = pos[i3 + 1]; tmp[2] = pos[i3 + 2];
      enforceDirectionalClearance(tmp, query, 0.0042, antDir, sample);
      pos[i3] = tmp[0]; pos[i3 + 1] = tmp[1]; pos[i3 + 2] = tmp[2];
      const d = Math.hypot(tmp[0] - rest[i3], tmp[1] - rest[i3 + 1], tmp[2] - rest[i3 + 2]);
      if (d > maxDisp) maxDisp = d;
    }
  }
  return { displacement: maxDisp, strain: maxStrain, pressure: maxPressure, occupied: 0 };
}

function deformAdnexa(part: ContactPart, pos: Float32Array, partHeat: Float32Array, ctx: FrameContext): PelvicOrganStats {
  const { state, query, tightRodBox, fundusMarker, entryMarker, sample } = ctx;
  const { cervixShift, uterusPitch, uterusPivot } = state;
  const count = part.points.length;
  const topo = getMeshTopology(part);
  const { rest, nearMask } = topo;
  nearMask.fill(0);

  const antDir: V3 = [0, 0.35, 0.94];
  const coarseCutSq = (query.maxRadius + 0.036) ** 2;
  const tmp: [number, number, number] = [0, 0, 0];
  let maxDisp = 0;

  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const rx = rest[i3], ry = rest[i3 + 1], rz = rest[i3 + 2];
    const distFromFundus = Math.hypot(rx - fundusMarker[0], ry - fundusMarker[1], rz - fundusMarker[2]);
    const tether = Math.exp(-Math.max(0, distFromFundus - 0.022) / 0.056);
    transformUterinePoint(rx, ry, rz, uterusPivot, uterusPitch * tether,
      [cervixShift[0] * tether, cervixShift[1] * tether, cervixShift[2] * tether], tmp);
    if (tmp[0] >= tightRodBox.minX && tmp[0] <= tightRodBox.maxX
      && tmp[1] >= tightRodBox.minY && tmp[1] <= tightRodBox.maxY
      && tmp[2] >= tightRodBox.minZ && tmp[2] <= tightRodBox.maxZ
      && coarseDistSq(tmp[0], tmp[1], tmp[2], query) <= coarseCutSq) {
      nearestProp(tmp[0], tmp[1], tmp[2], query, sample);
      if (sample.dist < sample.radius + 0.011) nearMask[i] = 1;
      if (sample.radius > 0.0005 && sample.dist < sample.radius + 0.005) {
        const sideDir: V3 = [rx >= entryMarker[0] ? 0.65 : -0.65, 0.25, 0.72];
        enforceDirectionalClearance(tmp, query, 0.005, sideDir, sample);
      }
    }
    pos[i3] = tmp[0]; pos[i3 + 1] = tmp[1]; pos[i3 + 2] = tmp[2];
    const disp = Math.hypot(tmp[0] - rx, tmp[1] - ry, tmp[2] - rz);
    if (disp > maxDisp) maxDisp = disp;
    partHeat[i] = clamp(state.uterineStrain * tether * 0.35, 0, 0.6);
  }
  if (enforceTriangleClearance(pos, part.faces, query, 0.0045, antDir, sample, topo, 3, true)) {
    for (let i = 0; i < count; i++) {
      if (nearMask[i] === 0) continue;
      const i3 = i * 3;
      const d = Math.hypot(pos[i3] - rest[i3], pos[i3 + 1] - rest[i3 + 1], pos[i3 + 2] - rest[i3 + 2]);
      if (d > maxDisp) maxDisp = d;
    }
  }
  return { displacement: maxDisp, strain: 0, pressure: 0, occupied: 0 };
}

function deformLigament(part: ContactPart, pos: Float32Array, partHeat: Float32Array, ctx: FrameContext): PelvicOrganStats {
  const { state, query, tightRodBox, externalMarker, sample } = ctx;
  const { cervixShift, uterusPitch, uterusPivot } = state;
  const count = part.points.length;
  const isLeft = part.id.endsWith('left');
  const latDir: V3 = [isLeft ? 0.96 : -0.96, 0.14, 0.24];
  const topo = getMeshTopology(part);
  const { rest, nearMask } = topo;
  nearMask.fill(0);

  const tmp: [number, number, number] = [0, 0, 0];
  let maxDisp = 0;
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const rx = rest[i3], ry = rest[i3 + 1], rz = rest[i3 + 2];
    const distCerv = Math.hypot(rx - externalMarker[0], ry - externalMarker[1], rz - externalMarker[2]);
    const weight = Math.exp(-Math.max(0, distCerv - 0.015) / 0.036);
    transformUterinePoint(rx, ry, rz, uterusPivot, uterusPitch * weight,
      [cervixShift[0] * weight, cervixShift[1] * weight, cervixShift[2] * weight], tmp);
    if (tmp[0] >= tightRodBox.minX && tmp[0] <= tightRodBox.maxX
      && tmp[1] >= tightRodBox.minY && tmp[1] <= tightRodBox.maxY
      && tmp[2] >= tightRodBox.minZ && tmp[2] <= tightRodBox.maxZ) {
      nearMask[i] = 1;
      enforceDirectionalClearance(tmp, query, 0.006, latDir, sample);
    }
    pos[i3] = tmp[0]; pos[i3 + 1] = tmp[1]; pos[i3 + 2] = tmp[2];
    const disp = Math.hypot(tmp[0] - rx, tmp[1] - ry, tmp[2] - rz);
    if (disp > maxDisp) maxDisp = disp;
    partHeat[i] = clamp(state.cervicalStrain * weight * 0.85, 0, 1.2);
  }
  if (enforceTriangleClearance(pos, part.faces, query, 0.0055, latDir, sample, topo, 3, true)) {
    for (let i = 0; i < count; i++) {
      const i3 = i * 3;
      const d = Math.hypot(pos[i3] - rest[i3], pos[i3 + 1] - rest[i3 + 1], pos[i3 + 2] - rest[i3 + 2]);
      if (d > maxDisp) maxDisp = d;
    }
  }
  return { displacement: maxDisp, strain: 0, pressure: 0, occupied: 0 };
}

function deformBladderOrRectum(part: ContactPart, pos: Float32Array, partHeat: Float32Array, ctx: FrameContext): PelvicOrganStats {
  const { state, bones, query, shaftRefRadius, fundusMarker, sample } = ctx;
  const { cervixShift } = state;
  const count = part.points.length;
  const rest = getMeshTopology(part).rest;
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
    const i3 = i * 3;
    const rx = rest[i3], ry = rest[i3 + 1], rz = rest[i3 + 2];
    let px = rx, py = ry, pz = rz;
    let localHeat = 0;

    if (rx >= gBox.minX && rx <= gBox.maxX && ry >= gBox.minY && ry <= gBox.maxY && rz >= gBox.minZ && rz <= gBox.maxZ) {
      const gauss = Math.exp(-coarseDistSq(rx, ry, rz, query) * invTwoSigmaSq);
      const preShift = preAmp * gauss;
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

    pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
    partHeat[i] = localHeat;
  }

  const maxDisp = deformOrganSmoothly(pos, part, query, 0.0062, cohDir, sample, isBladder ? 4 : 6, sigma * 1.6);
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const d = Math.hypot(pos[i3] - rest[i3], pos[i3 + 1] - rest[i3 + 1], pos[i3 + 2] - rest[i3 + 2]);
    partHeat[i] = Math.max(partHeat[i], clamp(d / 0.048, 0, 0.85));
  }
  return { displacement: maxDisp, strain: 0, pressure: 0, occupied: 0 };
}

function deformBowel(part: ContactPart, pos: Float32Array, partHeat: Float32Array, ctx: FrameContext): PelvicOrganStats {
  const { state, bulge, bones, query, shaftRefRadius, pouchBlend, fundusMarker, sample } = ctx;
  const { cervixShift, uterusPitch, uterusPivot } = state;
  const count = part.points.length;
  const rest = getMeshTopology(part).rest;
  const liftedFundus: [number, number, number] = [0, 0, 0];
  transformUterinePoint(fundusMarker[0], fundusMarker[1], fundusMarker[2], uterusPivot, uterusPitch, cervixShift, liftedFundus);

  const liftAmp = cervixShift[1];
  const bowelDir: V3 = pouchBlend > 0.1 ? [0, 0.36, 0.933] : [0, 0.30, 0.954];
  const sigma = 0.072 + pouchBlend * 0.018;
  const invTwoSigmaSq = 1 / (2 * sigma * sigma);
  const preAmp = Math.min(0.052, (shaftRefRadius + 0.022) * 1.12) + pouchBlend * 0.024;
  const gBox = queryAabb(query, sigma * 2.5);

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

    if (px >= gBox.minX && px <= gBox.maxX && py >= gBox.minY && py <= gBox.maxY && pz >= gBox.minZ && pz <= gBox.maxZ) {
      const gauss = Math.exp(-coarseDistSq(px, py, pz, query) * invTwoSigmaSq);
      const preShift = preAmp * gauss;
      px += bowelDir[0] * preShift;
      py += bowelDir[1] * preShift;
      pz += bowelDir[2] * preShift;
      localHeat = Math.max(localHeat, gauss * 0.42);
    }

    pos[i3] = px; pos[i3 + 1] = py; pos[i3 + 2] = pz;
    partHeat[i] = clamp(localHeat, 0, 0.65);
  }

  const maxDisp = deformOrganSmoothly(
    pos, part, query, 0.0078, bowelDir, sample, 5, sigma * 1.6,
    { bones, bulge },
  );
  for (let i = 0; i < count; i++) {
    const i3 = i * 3;
    const d = Math.hypot(pos[i3] - rest[i3], pos[i3 + 1] - rest[i3 + 1], pos[i3 + 2] - rest[i3 + 2]);
    partHeat[i] = clamp(Math.max(partHeat[i], d / 0.090 * 0.55), 0, 0.65);
  }
  return { displacement: maxDisp, strain: 0, pressure: 0, occupied: 0 };
}

function buildFrameContext(anatomy: ContactAnatomy, frame: ContactFrame, state: PelvicIllustrationState): FrameContext {
  const fullAxis = state.coilRadii.length >= 2 ? state.coilAxis : state.propAxis;
  const fullRadii = state.coilRadii.length >= 2 ? state.coilRadii : state.propRadii;
  const query = buildPropQuery(fullAxis, fullRadii);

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

  const fundusMarker = anatomy.pelvic?.markers.find(m => m.id === 'fundus')?.point ?? [0, 0.837, -0.045];
  const externalMarker = anatomy.pelvic?.markers.find(m => m.id === 'external')?.point ?? [0, 0.809, -0.088];
  const entryMarker = anatomy.pelvic?.markers.find(m => m.id === 'entry')?.point ?? anatomy.stations[0].point;

  const vagFrames = state.effectiveDepth > 0.012 ? buildRodFrames(fullAxis, fullRadii, entryMarker[1] - 0.001) : [];
  const totalVagArc = vagFrames.length >= 2 ? vagFrames[vagFrames.length - 1].s : 0;
  const pouchBlend = vagFrames.length >= 2 ? smoothstep(0.36, 0.48, state.effectiveDepth) : 0;
  const stemEndS = Math.min(totalVagArc * 0.85, 0.225);
  const coilFrames = pouchBlend > 1e-4 ? vagFrames.filter(fr => fr.s >= stemEndS - 0.015) : [];

  let pCenter: V3 = [0, 0.99, -0.036];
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
    pCenter = [(cMinX + cMaxX) * 0.5, (cMinY + cMaxY) * 0.5, (cMinZ + cMaxZ) * 0.5];
  }

  return {
    state,
    bulge: frame.bulge ?? 0,
    bones: getBoneBounds(anatomy),
    query,
    tightRodBox: queryAabb(query, 0.025),
    shaftRefRadius,
    vagFrames,
    coilFrames,
    totalVagArc,
    stemEndS,
    pouchBlend,
    pCenter,
    tentBlend: smoothstep(0.016, 0.052, state.effectiveDepth),
    fundusMarker,
    externalMarker,
    entryMarker,
    sample: { dist: 1, radius: 0, dx: 1, dy: 0, dz: 0, tx: 0, ty: 1, tz: 0, sNorm: 0, beyondTip: 0 },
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

  const active = state.effectiveDepth > 0 || state.vaultStretch > 1e-6 || state.relaxation > 1e-5;
  const ctx = active ? buildFrameContext(anatomy, frame, state) : undefined;

  for (const part of anatomy.parts) {
    const count = part.points.length;
    const pos = new Float32Array(count * 3);
    const partHeat = new Float32Array(count);

    if (part.fixed || !ctx) {
      const rest = getMeshTopology(part).rest;
      pos.set(rest);
      positions.set(part.id, pos);
      heat.set(part.id, partHeat);
      stats.set(part.id, { displacement: 0, strain: 0, pressure: 0, occupied: 0 });
      continue;
    }

    let organStats: PelvicOrganStats;
    if (part.id === 'vagina') organStats = deformVagina(part, pos, partHeat, ctx);
    else if (part.id === 'cervix' || part.id === 'uterus') organStats = deformUterusOrCervix(part, pos, partHeat, ctx);
    else if (part.id === 'ovaries' || part.id === 'tubes') organStats = deformAdnexa(part, pos, partHeat, ctx);
    else if (part.id.startsWith('uterosacral') || part.id.startsWith('cardinal')) organStats = deformLigament(part, pos, partHeat, ctx);
    else if (part.id === 'bladder' || part.id === 'rectum') organStats = deformBladderOrRectum(part, pos, partHeat, ctx);
    else if (part.id === 'small-bowel' || part.id === 'colon' || part.id === 'duodenum') organStats = deformBowel(part, pos, partHeat, ctx);
    else {
      pos.set(getMeshTopology(part).rest);
      organStats = { displacement: 0, strain: 0, pressure: 0, occupied: 0 };
    }

    positions.set(part.id, pos);
    heat.set(part.id, partHeat);
    stats.set(part.id, organStats);
  }

  const result: PelvicDeformationResult = { positions, heat, stats };
  deformCache.set(state, result);
  return result;
}
