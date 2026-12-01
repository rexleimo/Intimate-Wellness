import { add, clamp, cross, dot, length, mix, mul, sub, unit } from './contact-math.ts';
import { entranceDirection, profileRadius } from './contact-profile.ts';
import type {
  ContactFrame,
  ContactLoading,
  ContactProfile,
  ContactRoute,
  ContactSettings,
  ContactStation,
  PelvicIllustrationState,
  V3,
} from './contact-types.ts';

const CONTACT_DT = 1 / 48;
const SWEEP_STEP = 0.0005;
const BETA = 3;
const STRAIN_YIELD = 1.35;
const PROP_SAMPLE_COUNT = 64;
const OUTLINE_ROWS = 19;
const OUTLINE_SIDES = 12;
const CANAL_SAMPLES = 32;

// Normal physiological vaginal + posterior-fornix accommodation reference (~143 mm).
// In prescribed mode, props enter completely (0.0 mm outside remainder) by sliding BEHIND the closed cervix
// into the elastic posterior vaginal fornix (tenting), pushing the intact ~7.5 cm uterus & cervix anteriorly-superiorly
// WITHOUT entering or stretching the uterine cavity.
const PHYSIOLOGICAL_VAULT_LIMIT = 0.143;

type PathNode = { point: V3; tangent: V3; normal: V3; arc: number; curvature: number };

function smoothstep(edge0: number, edge1: number, x: number) {
  const t = clamp((x - edge0) / Math.max(1e-9, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function membraneEnergy(displacement: number, radius: number, stiffness: number) {
  const s = displacement / radius;
  if (s <= STRAIN_YIELD) return stiffness * displacement * displacement * (0.5 + BETA * s * s / 4);
  const e0 = stiffness * (radius * STRAIN_YIELD) ** 2 * (0.5 + BETA * STRAIN_YIELD * STRAIN_YIELD / 4);
  const f0 = STRAIN_YIELD * (1 + BETA * STRAIN_YIELD * STRAIN_YIELD);
  const slope = 1 + 0.45 * BETA * STRAIN_YIELD * STRAIN_YIELD;
  const ds = s - STRAIN_YIELD;
  return e0 + stiffness * radius * radius * (f0 * ds + 0.5 * slope * ds * ds);
}

function membraneForce(displacement: number, radius: number, stiffness: number) {
  const s = displacement / radius;
  if (s <= STRAIN_YIELD) return stiffness * displacement * (1 + BETA * s * s);
  const f0 = STRAIN_YIELD * (1 + BETA * STRAIN_YIELD * STRAIN_YIELD);
  const slope = 1 + 0.45 * BETA * STRAIN_YIELD * STRAIN_YIELD;
  return stiffness * radius * (f0 + slope * (s - STRAIN_YIELD));
}

function relaxScalar(value: number, velocity: number, stiffness: number, mass: number, target: number, dt: number) {
  const damping = Math.max(stiffness * 0.10, 2.04 * Math.sqrt(stiffness * mass));
  const disc = Math.sqrt(Math.max(0, damping * damping - 4 * stiffness * mass));
  const slow = -2 * stiffness / (damping + disc);
  const fast = -(damping + disc) / (2 * mass);
  const a = Math.abs(slow - fast) > 1e-9 ? (velocity - fast * value) / (slow - fast) : value;
  const b = value - a;
  const next = Math.max(0, a * Math.exp(slow * dt) + b * Math.exp(fast * dt));
  let vel = a * slow * Math.exp(slow * dt) + b * fast * Math.exp(fast * dt);
  if (target > next) return { value: target, velocity: Math.max(0, (target - value) / dt) };
  if (next < 2.5e-5 && target <= 1e-7) return { value: 0, velocity: 0 };
  if (next === 0) vel = 0;
  return { value: next, velocity: vel };
}

function rotatePitch(point: V3, pivot: V3, pitch: number, shift: V3): V3 {
  const cos = Math.cos(pitch), sin = Math.sin(pitch);
  const dy = point[1] - pivot[1], dz = point[2] - pivot[2];
  return [
    point[0] + shift[0],
    pivot[1] + dy * cos + dz * sin + shift[1],
    pivot[2] - dy * sin + dz * cos + shift[2],
  ];
}

function evalCatmullRom(pts: V3[], u: number): V3 {
  const n = pts.length - 1;
  const s = clamp(u) * n;
  const i = Math.min(n - 1, Math.floor(s));
  const t = s - i;
  const p0 = pts[Math.max(0, i - 1)];
  const p1 = pts[i];
  const p2 = pts[Math.min(n, i + 1)];
  const p3 = pts[Math.min(n, i + 2)];
  const t2 = t * t, t3 = t2 * t;
  return [0, 1, 2].map(axis =>
    0.5 * (
      2 * p1[axis]
      + (-p0[axis] + p2[axis]) * t
      + (2 * p0[axis] - 5 * p1[axis] + 4 * p2[axis] - p3[axis]) * t2
      + (-p0[axis] + 3 * p1[axis] - 3 * p2[axis] + p3[axis]) * t3
    )) as V3;
}

/**
 * Build a smooth, C1-continuous, BONE-CLEAR POSTERIOR-FORNIX TENTING path following the real pelvic Axis of Carus:
 * 1) 0 .. 80.6 mm (pelvic outlet): deflects smoothly posteriorly under the pubic arch proportional to shaft radius
 *    so even thick M/L/XL shafts stay 100% clear of the pubic bone (pubis ends posteriorly around Z = -79 mm at Y = 755..785 mm,
 *    while sacrum does not begin until Y = 835 mm!).
 * 2) 80.6 .. 295 mm (true pelvic cavity -> pelvic inlet): glides behind the intact closed cervix & uterus and curves
 *    ANTERIORLY along the real Axis of Carus in front of the sacral promontory (sacrum juts forward to Z = -84.4 mm at
 *    Y = 895..925 mm, so our axis passes cleanly at Z = -56..-46 mm — > 10 mm clear of sacrum!), ending at Y ~975..985 mm
 *    strictly BELOW the navel (Y = 1002 mm) and > 22 cm below nipples.
 * 3) > 295 mm (350..1500 mm): continues in a bone-clear retro-uterine lower-abdominal arch & spaced loops strictly
 *    in front of the spine/sacrum (Z >= -62 mm) and strictly below diaphragm/thorax (Y <= 1085 mm).
 */
function buildPosteriorFornixPath(
  stations: ContactStation[],
  angle: number,
  requiredLength: number,
  maxShaftRadius: number,
): PathNode[] {
  const entry = stations[0];
  const rad = angle * Math.PI / 180;
  const cx = entry.point[0];
  const rawPoints: V3[] = [];

  // Posterior shift under pubic arch (Y = 742..800 mm) so even thick M/L/XL shafts stay 100% clear of the pubic rami!
  const pubicClearShift = Math.min(0.030, Math.max(0.010, maxShaftRadius + 0.001));

  // 1. Resting vaginal canal (0 .. ~80.6 mm) with entry-angle bias & smooth pubic-arch posterior clearance
  //    Taper pubicClearShift gently above the pubic symphysis (Y > 795 mm) so the transition into the upward
  //    Axis-of-Carus curve behind the cervix is C2-smooth with ZERO sharp V-kink!
  for (let i = 0; i < stations.length; i++) {
    const st = stations[i];
    const offset = Math.sin(rad) * st.arc * Math.exp(-st.arc / 0.048);
    const yNorm = clamp((st.point[1] - 0.738) / 0.078);
    const pubisBell = Math.sin(yNorm * Math.PI);
    const zWeight = 0.62 * (1 - 0.42 * yNorm * yNorm) + 0.38 * pubisBell;
    const pt = add(st.point, mul(entry.normal, offset));
    rawPoints.push([pt[0], pt[1], pt[2] - pubicClearShift * zWeight]);
  }

  // 2. Real Axis of Carus: curves smoothly UPWARD & ANTERIORLY in front of the sacral promontory (Z = -84.4 mm at Y = 900..920 mm)!
  const vaultEnd = rawPoints.at(-1)!;
  const ascentCtrl: V3[] = [
    rawPoints[Math.max(0, rawPoints.length - 5)],
    vaultEnd,
    [cx, 0.848, -0.092], // behind cervix in wide mid-pelvis (sacrum is at Z = -162 mm here!)
    [cx, 0.884, -0.065], // curves anteriorly around the sacral hollow (sacrum at Z = -104 mm -> >20mm clear!)
    [cx, 0.916, -0.044], // passes cleanly IN FRONT OF sacral promontory (sacrum at Z = -84.4 mm -> >20mm clear!)
    [cx, 0.952, -0.036], // glides smoothly upward in lower abdomen behind intact displaced uterus
    [cx, 0.986, -0.030], // ~290 mm tip reaches Y ~980..988 mm (strictly BELOW navel Y=1002 mm!)
  ];

  let prev = vaultEnd;
  let totalArc = 0;
  for (let i = 1; i < rawPoints.length; i++) totalArc += length(sub(rawPoints[i], rawPoints[i - 1]));

  const ascentSteps = 60;
  const startU = 1 / (ascentCtrl.length - 1);
  for (let i = 1; i <= ascentSteps; i++) {
    const u = startU + (1 - startU) * (i / ascentSteps);
    const p = evalCatmullRom(ascentCtrl, u);
    const seg = length(sub(p, prev));
    if (seg > 1e-5) {
      rawPoints.push(p);
      totalArc += seg;
      prev = p;
    }
  }

  // 3. Smooth lower-abdominal arch & spaced loops for extreme 350..1500 mm lengths (stays in front of sacrum/spine & Y <= 1085 mm)
  const targetArc = Math.max(requiredLength + 0.08, 0.36);
  if (targetArc > totalArc) {
    const spiralCtrl: V3[] = [
      rawPoints[Math.max(0, rawPoints.length - 6)],
      prev,
      [cx + 0.042, 1.028, -0.024],
      [cx + 0.010, 1.058, -0.022],
      [cx - 0.052, 1.044, -0.036],
      [cx - 0.072, 1.012, -0.048],
    ];

    const centerZ = -0.036; // strictly in front of sacral promontory & lumbar spine!
    const outerTurns = 2.75;
    const ptsPerTurn = 16;
    const outerTotal = Math.ceil(outerTurns * ptsPerTurn);
    for (let k = 1; k <= outerTotal; k++) {
      const frac = k / outerTotal;
      const theta = Math.PI + frac * outerTurns * Math.PI * 2;
      // Keep spiral strictly ABOVE displaced intact uterine fundus (Y >= 942 mm) & below diaphragm (Y <= 1048 mm)!
      const y = 1.038 - frac * 0.094; // 1038 -> 944 mm
      const env = 0.85 + 0.15 * Math.sin(frac * Math.PI);
      const rx = 0.072 * env;
      const rz = 0.027 * env;
      spiralCtrl.push([cx + rx * Math.cos(theta), y, centerZ + rz * Math.sin(theta)]);
    }

    const innerTurns = 1.45;
    const innerTotal = Math.ceil(innerTurns * ptsPerTurn);
    for (let k = 1; k <= innerTotal; k++) {
      const frac = k / innerTotal;
      const theta = Math.PI + outerTurns * Math.PI * 2 + frac * innerTurns * Math.PI * 2;
      const y = 0.948 + frac * 0.098; // 948 -> 1046 mm
      const rx = 0.034;
      const rz = 0.017;
      spiralCtrl.push([cx + rx * Math.cos(theta), y, centerZ + rz * Math.sin(theta)]);
    }

    const totalSubsteps = (spiralCtrl.length - 2) * 10;
    const sStartU = 1 / (spiralCtrl.length - 1);
    for (let i = 1; i <= totalSubsteps && totalArc < targetArc; i++) {
      const u = sStartU + (1 - sStartU) * (i / totalSubsteps);
      const p = evalCatmullRom(spiralCtrl, u);
      const seg = length(sub(p, prev));
      if (seg > 1e-5) {
        rawPoints.push(p);
        totalArc += seg;
        prev = p;
      }
    }
  }

  // Uniformly resample at ~5 mm spacing and run C2 [0.25, 0.5, 0.25] smoothing on interior points
  // so there is NEVER a sharp tangent kink anywhere along the Axis of Carus or spiral transition!
  const rawArcs: number[] = [0];
  for (let i = 1; i < rawPoints.length; i++) {
    rawArcs.push(rawArcs[i - 1] + length(sub(rawPoints[i], rawPoints[i - 1])));
  }
  const totalRawArc = rawArcs.at(-1) ?? 0;
  const sampleCount = Math.max(12, Math.round(totalRawArc / 0.005));
  let smoothPoints: V3[] = [];
  let cursor = 0;
  for (let k = 0; k <= sampleCount; k++) {
    const s = (k / sampleCount) * totalRawArc;
    while (cursor < rawArcs.length - 2 && rawArcs[cursor + 1] < s) cursor++;
    const segLen = Math.max(1e-9, rawArcs[cursor + 1] - rawArcs[cursor]);
    smoothPoints.push(mix(rawPoints[cursor], rawPoints[cursor + 1], clamp((s - rawArcs[cursor]) / segLen)));
  }
  for (let pass = 0; pass < 6; pass++) {
    const next: V3[] = smoothPoints.map(p => [p[0], p[1], p[2]]);
    for (let i = 2; i < smoothPoints.length - 2; i++) {
      const a = smoothPoints[i - 1], b = smoothPoints[i], c = smoothPoints[i + 1];
      next[i] = [
        0.25 * a[0] + 0.5 * b[0] + 0.25 * c[0],
        0.25 * a[1] + 0.5 * b[1] + 0.25 * c[1],
        0.25 * a[2] + 0.5 * b[2] + 0.25 * c[2],
      ];
    }
    smoothPoints = next;
  }

  const arcs: number[] = [0];
  for (let i = 1; i < smoothPoints.length; i++) {
    arcs.push(arcs[i - 1] + length(sub(smoothPoints[i], smoothPoints[i - 1])));
  }

  const nodes: PathNode[] = [];
  let prevNormal: V3 = entry.normal;
  for (let i = 0; i < smoothPoints.length; i++) {
    const a = smoothPoints[Math.max(0, i - 1)];
    const b = smoothPoints[Math.min(smoothPoints.length - 1, i + 1)];
    const tangent = unit(sub(b, a));
    let normal = sub(prevNormal, mul(tangent, dot(prevNormal, tangent)));
    if (length(normal) < 1e-5) {
      const hint: V3 = Math.abs(tangent[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0];
      normal = sub(hint, mul(tangent, dot(hint, tangent)));
    }
    normal = unit(normal);
    prevNormal = normal;

    const i0 = Math.max(0, i - 2), i1 = Math.min(smoothPoints.length - 1, i + 2);
    const t0 = unit(sub(smoothPoints[Math.min(smoothPoints.length - 1, i0 + 1)], smoothPoints[Math.max(0, i0 - 1)]));
    const t1 = unit(sub(smoothPoints[Math.min(smoothPoints.length - 1, i1 + 1)], smoothPoints[Math.max(0, i1 - 1)]));
    const curvature = Math.acos(clamp(dot(t0, t1), -1, 1)) / Math.max(1e-6, arcs[i1] - arcs[i0]);

    nodes.push({ point: smoothPoints[i], tangent, normal, arc: arcs[i], curvature });
  }
  return nodes;
}

function samplePelvicPath(
  nodes: PathNode[],
  stations: ContactStation[],
  arc: number,
  angle: number,
): { point: V3; tangent: V3; normal: V3; curvature: number } {
  const first = nodes[0];
  if (arc < 0) {
    // Anchor strictly at nodes[0] along its C1 tangent (or angled entrance) so there is ZERO horizontal step/saucer at arc = 0!
    const baseDir = Math.abs(angle) > 1e-4 ? entranceDirection(stations, angle) : first.tangent;
    const baseNormal = unit(sub(first.normal, mul(baseDir, dot(first.normal, baseDir))));
    return { point: add(first.point, mul(baseDir, arc)), tangent: baseDir, normal: baseNormal, curvature: 0 };
  }
  const last = nodes.at(-1)!;
  if (arc >= last.arc) {
    return {
      point: add(last.point, mul(last.tangent, arc - last.arc)),
      tangent: last.tangent,
      normal: last.normal,
      curvature: 0,
    };
  }
  let low = 0, high = nodes.length - 1;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (nodes[mid].arc <= arc) low = mid; else high = mid;
  }
  const a = nodes[low], b = nodes[high];
  const w = clamp((arc - a.arc) / Math.max(1e-12, b.arc - a.arc));
  const tangent = unit(mix(a.tangent, b.tangent, w));
  const rawN = mix(a.normal, b.normal, w);
  const normal = unit(sub(rawN, mul(tangent, dot(rawN, tangent))));
  return {
    point: mix(a.point, b.point, w),
    tangent,
    normal,
    curvature: a.curvature * (1 - w) + b.curvature * w,
  };
}

function buildPelvicPose(
  nodes: PathNode[],
  stations: ContactStation[],
  profile: ContactProfile,
  advance: number,
  angle: number,
  rigidOffset: V3 = [0, 0, 0],
) {
  const entry = stations[0];
  const entryDir = entranceDirection(stations, angle);
  const rigidStart = add(entry.point, rigidOffset);
  const pose = new Float32Array(profile.rings.length * 9);
  const baseNormal = unit(sub(entry.normal, mul(entryDir, dot(entry.normal, entryDir))));
  const baseBinormal = cross(entryDir, baseNormal);

  if (profile.rigid) {
    profile.rings.forEach((ring, i) => {
      const arc = advance - profile.length + ring.height;
      const point = add(rigidStart, mul(entryDir, arc));
      pose.set([...point, ...baseNormal, ...baseBinormal], i * 9);
    });
  } else {
    profile.rings.forEach((ring, i) => {
      const arc = advance - profile.length + ring.height;
      const sample = samplePelvicPath(nodes, stations, arc, angle);
      const binormal = cross(sample.tangent, sample.normal);
      pose.set([...sample.point, ...sample.normal, ...binormal], i * 9);
    });
  }

  const activeStart = Math.max(-0.02, advance - profile.length);
  const activeEnd = Math.max(activeStart + 0.005, advance);
  const propAxis = new Float32Array(PROP_SAMPLE_COUNT * 3);
  const propRadii = new Float32Array(PROP_SAMPLE_COUNT);
  for (let i = 0; i < PROP_SAMPLE_COUNT; i++) {
    const s = activeStart + (i / (PROP_SAMPLE_COUNT - 1)) * (activeEnd - activeStart);
    const height = profile.length - advance + s;
    const pt = profile.rigid
      ? add(rigidStart, mul(entryDir, s))
      : samplePelvicPath(nodes, stations, s, angle).point;
    propAxis[i * 3] = pt[0];
    propAxis[i * 3 + 1] = pt[1];
    propAxis[i * 3 + 2] = pt[2];
    propRadii[i] = profileRadius(profile, height);
  }

  const tipSample = profile.rigid
    ? { point: add(rigidStart, mul(entryDir, advance)), tangent: entryDir }
    : samplePelvicPath(nodes, stations, advance, angle);

  return {
    pose,
    propAxis,
    propRadii,
    tipPoint: tipSample.point,
    tipDirection: tipSample.tangent,
  };
}

export function createPelvicIllustrationSolver(
  anatomy: ContactRoute,
  profile: ContactProfile,
  settings: ContactSettings,
  loading: ContactLoading = 'prescribed',
  checkpoint?: () => void,
) {
  const pelvic = anatomy.pelvic!;
  const stations = anatomy.stations;
  const entry = stations[0];
  const restLength = anatomy.length;

  // Prescribed mode achieves 0.0 mm external remainder via posterior-fornix tenting along the bone-clear Axis of Carus;
  // force mode arrests at force/strain equilibrium.
  const end = loading === 'prescribed' ? profile.length : Math.min(profile.length, PHYSIOLOGICAL_VAULT_LIMIT);
  const maxShaftRadius = profile.rings.reduce((m, r) => (r.height > profile.length * 0.12 ? Math.max(m, r.radius) : m), 0.015);
  const pathNodes = buildPosteriorFornixPath(stations, settings.angle, profile.length, maxShaftRadius);

  const uterusPivot: V3 = pelvic.markers.find(m => m.id === 'external')?.point ?? stations.at(-1)!.point;
  const extensionDir = samplePelvicPath(pathNodes, stations, restLength + 0.02, settings.angle).tangent;
  const extensionCurveDir = samplePelvicPath(pathNodes, stations, restLength + 0.06, settings.angle).tangent;

  const restCanalAxis = new Float32Array(CANAL_SAMPLES * 3);
  for (let i = 0; i < CANAL_SAMPLES; i++) {
    const s = (i / (CANAL_SAMPLES - 1)) * restLength;
    const p = samplePelvicPath(pathNodes, stations, s, 0).point;
    restCanalAxis[i * 3] = p[0];
    restCanalAxis[i * 3 + 1] = p[1];
    restCanalAxis[i * 3 + 2] = p[2];
  }

  const spans = stations.map((_s, i) =>
    (stations[Math.min(stations.length - 1, i + 1)].arc - stations[Math.max(0, i - 1)].arc) / 2);
  const restRadii = stations.map((s, i) => {
    const sec = pelvic.sections?.[i];
    return sec ? Math.max(0.0085, Math.sqrt(sec[0] * sec[1])) : Math.max(0.009, s.radius);
  });
  const stiffnesses = stations.map((s, i) =>
    2 * Math.PI * s.young * settings.stiffness * s.thickness * spans[i] / restRadii[i]);
  const masses = stations.map((s, i) =>
    Math.max(0.00002, 1000 * 2 * Math.PI * restRadii[i] * s.thickness * spans[i]));
  const curvatures = stations.map((s) => samplePelvicPath(pathNodes, stations, s.arc, settings.angle).curvature);

  const wall = new Float64Array(stations.length);
  const wallVel = new Float64Array(stations.length);
  let vaultState = { value: 0, velocity: 0 };
  let pitchState = { value: 0, velocity: 0 };
  let shiftYState = { value: 0, velocity: 0 };
  let shiftZPos = { value: 0, velocity: 0 };
  let shiftZNeg = { value: 0, velocity: 0 };
  let bladderState = { value: 0, velocity: 0 };
  let rectumState = { value: 0, velocity: 0 };
  let relaxEnv = { value: 0, velocity: 0 };

  let advance = -0.018;
  let stop: { advance: number; direction: number; limit: 'force' | 'strain' } | undefined;
  let lastContact: { advance: number; direction: number; value: ReturnType<typeof resistance> } | undefined;

  const cervicalRefStations = pelvic.cervical.filter(s => s.organ !== 'vagina');

  const restShiftedPoints = stations.map(s => samplePelvicPath(pathNodes, stations, s.arc, 0).point);

  function evaluate(depth: number) {
    let elastic = 0, bending = 0, normalForce = 0;
    let vaginalStrain = 0, cervicalStrain = 0, uterineStrain = 0;
    const overlaps = new Float64Array(stations.length);
    const envelopes = new Float64Array(stations.length);
    const elasticTerms = new Float64Array(stations.length);
    const bendingTerms = new Float64Array(stations.length);

    const direction = entranceDirection(stations, settings.angle);
    const activeDepth = Math.max(0, depth);

    for (let i = 0; i < stations.length; i++) {
      if ((i & 7) === 0) checkpoint?.();
      const station = stations[i];
      const basePt = restShiftedPoints[i];
      let radius = 0, offset = 0;
      if (activeDepth > 0 && (profile.rigid || station.arc <= activeDepth)) {
        const axial = profile.rigid ? dot(sub(basePt, restShiftedPoints[0]), direction) : station.arc;
        const height = profile.length - activeDepth + axial;
        radius = profileRadius(profile, height);
        if (radius > 0) {
          const axisPt = profile.rigid
            ? add(restShiftedPoints[0], mul(direction, axial))
            : samplePelvicPath(pathNodes, stations, station.arc, settings.angle).point;
          offset = length(sub(axisPt, basePt));
        }
      }
      const envelope = radius > 0 ? radius + offset : 0;
      const overlap = Math.max(0, envelope - restRadii[i]);
      overlaps[i] = overlap;
      envelopes[i] = envelope;

      const strain = overlap / restRadii[i];
      vaginalStrain = Math.max(vaginalStrain, strain);
      const eTerm = membraneEnergy(overlap, restRadii[i], stiffnesses[i]);
      elasticTerms[i] = eTerm;
      elastic += eTerm;
      normalForce += membraneForce(overlap, restRadii[i], stiffnesses[i]);

      if (!profile.rigid && radius > 0) {
        const bendR = Math.min(radius, 0.026);
        const inertia = Math.PI * bendR ** 4 / 4;
        const bTerm = 0.5 * settings.rodYoung * inertia * curvatures[i] ** 2 * spans[i];
        bendingTerms[i] = bTerm;
        bending += bTerm;
      }
    }

    // Posterior-fornix longitudinal tenting & uterosacral ligament traction beyond resting vaginal length (~80.6 mm)
    const fornixTent = Math.max(0, activeDepth - restLength);
    if (fornixTent > 0) {
      const stiff = settings.stiffness;
      const tipR = Math.max(0.008, profileRadius(profile, profile.length - Math.min(profile.length * 0.5, 0.025)));
      const effTent = Math.min(0.18, fornixTent) + 0.055 * Math.log1p(Math.max(0, fornixTent - 0.18) / 0.12);
      const kFornix = 128 * stiff * (tipR / 0.014);
      elastic += 0.5 * kFornix * effTent * effTent * (1 + 1.1 * Math.min(2.4, effTent / 0.09));
      normalForce += kFornix * effTent * (1 + 0.8 * Math.min(2.4, effTent / 0.09));

      if (!profile.rigid && fornixTent > 0.12) {
        const bendSpan = fornixTent - 0.12;
        const avgCurv = 11.0;
        const bendR = Math.min(Math.max(0.007, tipR), 0.024);
        const inertia = Math.PI * bendR ** 4 / 4;
        bending += 0.5 * settings.rodYoung * inertia * avgCurv * avgCurv * bendSpan * 0.25;
      }

      // Strain concentrates in the stretched posterior vaginal fornix (cervix/uterus only see modest ligament traction!)
      const tentStrain = effTent / 0.062;
      vaginalStrain = Math.max(vaginalStrain, Math.min(1.95, tentStrain * 1.05));
      cervicalStrain = Math.max(cervicalStrain, Math.min(0.75, tentStrain * 0.32));
      uterineStrain = Math.max(uterineStrain, Math.min(0.45, tentStrain * 0.18));
    }

    const maxStrain = Math.max(vaginalStrain, cervicalStrain, uterineStrain);
    const strainExceeded = vaginalStrain > 1.2 + 1e-7 || cervicalStrain > 0.8 + 1e-7 || uterineStrain > 0.6 + 1e-7;

    return {
      elastic, bending, normalForce,
      maxStrain, vaginalStrain, cervicalStrain, uterineStrain, strainExceeded,
      overlaps, envelopes, elasticTerms, bendingTerms, fornixTent,
    };
  }

  function resistance(depth: number, direction: number) {
    const current = evaluate(depth);
    const eps = 0.002;
    const beforeD = Math.max(-0.018, depth - eps);
    const afterD = Math.min(end, depth + eps);
    const before = evaluate(beforeD);
    const after = evaluate(afterD);
    const span = Math.max(1e-9, afterD - beforeD);
    const elasticForce = direction * (after.elastic - before.elastic) / span;
    const bendingForce = direction * (after.bending - before.bending) / span;
    const frictionForce = settings.friction * current.normalForce;
    const force = Math.max(0, elasticForce + bendingForce) + frictionForce;
    return { ...current, force, elasticForce, bendingForce, frictionForce, before, after, span };
  }

  return {
    end,
    step(requested: number, dt = CONTACT_DT): ContactFrame {
      checkpoint?.();
      const target = clamp(requested, -0.018, end);
      const direction = target >= advance ? 1 : -1;
      if (stop?.direction !== direction) stop = undefined;
      const stopped = stop?.advance === advance && (target - advance) * direction > 1e-8 ? stop : undefined;
      let blocked = stopped !== undefined;
      let limit: ContactFrame['limit'] = stopped?.limit ?? null;

      if (loading === 'prescribed') {
        advance = target;
      } else {
        for (let sweep = 0; !blocked && Math.abs(target - advance) > 1e-8 && sweep < 3000; sweep++) {
          const candidate = advance + direction * Math.min(SWEEP_STEP, Math.abs(target - advance));
          const trial = resistance(candidate, direction);
          if (!trial.strainExceeded && trial.force <= settings.drive + 1e-7) {
            advance = candidate;
            continue;
          }
          let low = 0, high = 1;
          for (let iter = 0; iter < 12; iter++) {
            const mid = (low + high) / 2;
            const probe = resistance(advance + (candidate - advance) * mid, direction);
            if (!probe.strainExceeded && probe.force <= settings.drive + 1e-7) low = mid; else high = mid;
          }
          advance += (candidate - advance) * low;
          blocked = true;
          limit = trial.strainExceeded ? 'strain' : 'force';
          stop = { advance, direction, limit };
        }
        if (!blocked && requested > end + 1e-6) {
          blocked = true;
          limit = 'boundary';
        }
      }

      const active = Math.abs(target - advance) > 1e-8 ? resistance(advance, direction) :
        lastContact?.advance === advance && lastContact.direction === direction ? lastContact.value : resistance(advance, direction);
      if (Math.abs(target - advance) > 1e-8) lastContact = { advance, direction, value: active };

      const exceeded: ContactFrame['exceeded'] = loading === 'prescribed'
        ? active.strainExceeded && active.force > settings.drive + 1e-7 ? 'both'
          : active.strainExceeded ? 'strain'
            : active.force > settings.drive + 1e-7 ? 'force' : null
        : null;

      const field = new Float32Array(stations.length * 4);
      let elasticEnergy = 0;
      for (let i = 0; i < stations.length; i++) {
        const next = relaxScalar(wall[i], wallVel[i], stiffnesses[i], masses[i], active.overlaps[i], dt);
        wall[i] = next.value;
        wallVel[i] = next.velocity;
        elasticEnergy += membraneEnergy(wall[i], restRadii[i], stiffnesses[i]);
        const pressure = active.overlaps[i] > 0
          ? membraneForce(wall[i], restRadii[i], stiffnesses[i]) / Math.max(1e-7, 2 * Math.PI * (restRadii[i] + wall[i]) * spans[i])
          : 0;
        field.set([wall[i], active.envelopes[i], restRadii[i], pressure], i * 4);
      }

      const effectiveDepth = Math.max(0, advance);
      const compliance = 1 / Math.sqrt(Math.max(0.35, settings.stiffness));
      const angleRad = settings.angle * Math.PI / 180;
      const angleEntryScale = smoothstep(0.005, 0.045, effectiveDepth);

      // Posterior-fornix tenting length beyond resting canal (~80.6 mm)
      const targetVault = Math.max(0, effectiveDepth - restLength);
      const fornixEngage = smoothstep(restLength * 0.55, restLength + 0.075, effectiveDepth);

      // Intact closed cervix & ~7.5 cm pear uterus stay SNUGLY seated right against the anterior wall
      // of the stretched posterior fornix (no floating gap!), rising smoothly upward (+Y) and anteriorly (+Z)!
      const shaftRadiusAtCervix = effectiveDepth > restLength * 0.55
        ? profileRadius(profile, Math.max(0, profile.length - effectiveDepth + restLength))
        : 0;
      const targetShiftY = Math.min(0.052,
        (fornixEngage * 0.030 + Math.min(0.024, targetVault * 0.14)) * (0.88 + 0.12 * compliance));
      // Snug anterior shift (+20..36 mm) keeps intact closed cervix & uterus flush against the anterior vaginal wall
      // without floating detached or colliding with the Axis-of-Carus rod!
      const targetShiftZ = Math.min(0.038, Math.max(-0.006,
        fornixEngage * (0.016 + shaftRadiusAtCervix * 0.72)
        + Math.min(0.010, targetVault * 0.045)
        - Math.sin(angleRad) * 0.006 * angleEntryScale));
      // Slight retroversion straightening as the posterior fornix supports the uterus from behind
      const targetPitch = clamp(fornixEngage * 0.14 * (0.85 + 0.15 * compliance), 0, 0.20);

      const peakWall = wall.reduce((m, v) => Math.max(m, v), 0);
      const targetBladder = peakWall * 0.72 + Math.max(0, Math.sin(angleRad)) * Math.min(0.18, effectiveDepth) * 0.05 + targetShiftZ * 0.45;
      const targetRectum = peakWall * 0.75 + Math.max(0, -Math.sin(angleRad)) * Math.min(0.18, effectiveDepth) * 0.05 + Math.min(0.018, targetVault * 0.08);

      vaultState = relaxScalar(vaultState.value, vaultState.velocity, 120 * settings.stiffness, 0.06, targetVault, dt);
      shiftYState = relaxScalar(shiftYState.value, shiftYState.velocity, 95 * settings.stiffness, 0.09, targetShiftY, dt);
      shiftZPos = relaxScalar(shiftZPos.value, shiftZPos.velocity, 95 * settings.stiffness, 0.09, Math.max(0, targetShiftZ), dt);
      shiftZNeg = relaxScalar(shiftZNeg.value, shiftZNeg.velocity, 95 * settings.stiffness, 0.09, Math.max(0, -targetShiftZ), dt);
      const signedShiftZ = shiftZPos.value - shiftZNeg.value;
      pitchState = relaxScalar(pitchState.value, pitchState.velocity, 85 * settings.stiffness, 0.08, targetPitch, dt);
      bladderState = relaxScalar(bladderState.value, bladderState.velocity, 80 * settings.stiffness, 0.05, targetBladder, dt);
      rectumState = relaxScalar(rectumState.value, rectumState.velocity, 80 * settings.stiffness, 0.05, targetRectum, dt);
      relaxEnv = relaxScalar(relaxEnv.value, relaxEnv.velocity, 100, 0.06, effectiveDepth > 0 ? 1 : 0, dt);

      const cervixShift: V3 = [0, shiftYState.value, signedShiftZ];
      const uterusPitch = pitchState.value;

      const rigidEntryOffset: V3 = profile.rigid ? [0, 0, -Math.min(0.016, Math.max(0.004, maxShaftRadius - 0.007))] : [0, 0, 0];
      const rigidStart = add(entry.point, rigidEntryOffset);
      const { pose, propAxis, propRadii, tipPoint, tipDirection } =
        buildPelvicPose(pathNodes, stations, profile, advance, settings.angle, rigidEntryOffset);
      const inside = clamp(advance, 0, profile.length);
      const outside = Math.max(0, profile.length - inside);
      const fullyInside = outside < 1e-4;

      // High-strain posterior-fornix laceration/perforation warning heat past normal ~143 mm limit!
      const riskIntensity = clamp(Math.max(
        (active.vaginalStrain - 0.70) / 0.55,
        smoothstep(PHYSIOLOGICAL_VAULT_LIMIT * 0.88, PHYSIOLOGICAL_VAULT_LIMIT * 1.45, effectiveDepth) * 0.98,
      ), 0, 1);

      const canalAxis = new Float32Array(CANAL_SAMPLES * 3);
      const liveCanalEnd = restLength + Math.min(vaultState.value, 0.36);
      const entryDir = entranceDirection(stations, settings.angle);
      for (let i = 0; i < CANAL_SAMPLES; i++) {
        const s = (i / (CANAL_SAMPLES - 1)) * liveCanalEnd;
        const p = profile.rigid && vaultState.value > 0.002
          ? mix(
              samplePelvicPath(pathNodes, stations, s, settings.angle).point,
              add(entry.point, mul(entryDir, s)),
              smoothstep(0.15, 0.85, i / (CANAL_SAMPLES - 1)),
            )
          : samplePelvicPath(pathNodes, stations, s, settings.angle).point;
        canalAxis[i * 3] = p[0];
        canalAxis[i * 3 + 1] = p[1];
        canalAxis[i * 3 + 2] = p[2];
      }

      // Dense full-length inside-rod polyline for exact 1:1 conformal posterior-fornix wrap & zero-clipping organ clearance!
      let coilAxis = new Float32Array(0);
      let coilRadii = new Float32Array(0);
      let minX = Infinity, maxX = -Infinity;
      let minY = Infinity, maxY = -Infinity;
      let minZ = Infinity, maxZ = -Infinity;
      let hasDeepFornix = false;

      if (effectiveDepth > 0.002) {
        const startS = Math.max(-0.025, effectiveDepth - profile.length);
        const totalSpan = effectiveDepth - startS;
        const sampleCount = Math.min(140, Math.max(24, Math.ceil(totalSpan / 0.011) + 1));
        coilAxis = new Float32Array(sampleCount * 3);
        coilRadii = new Float32Array(sampleCount);
        for (let i = 0; i < sampleCount; i++) {
          const s = startS + (i / (sampleCount - 1)) * totalSpan;
          const h = profile.length - effectiveDepth + s;
          const pt = profile.rigid
            ? add(rigidStart, mul(entryDir, s))
            : samplePelvicPath(pathNodes, stations, s, settings.angle).point;
          const r = profileRadius(profile, h);
          coilAxis[i * 3] = pt[0];
          coilAxis[i * 3 + 1] = pt[1];
          coilAxis[i * 3 + 2] = pt[2];
          coilRadii[i] = r;
          if (s >= restLength + 0.01) {
            hasDeepFornix = true;
            if (pt[0] - r < minX) minX = pt[0] - r;
            if (pt[0] + r > maxX) maxX = pt[0] + r;
            if (pt[1] - r < minY) minY = pt[1] - r;
            if (pt[1] + r > maxY) maxY = pt[1] + r;
            if (pt[2] - r < minZ) minZ = pt[2] - r;
            if (pt[2] + r > maxZ) maxZ = pt[2] + r;
          }
        }
      }

      // Tight bounding box of the deep retro-uterine posterior-fornix pouch (used ONLY for >480 mm coiled wraps, zero ballooning!)
      let fornixBoxCenter: V3 = [entry.point[0], 0.94, -0.052];
      let fornixBoxRadii: V3 = [0.024, 0.024, 0.020];
      if (hasDeepFornix) {
        fornixBoxCenter = [(minX + maxX) * 0.5, (minY + maxY) * 0.5, (minZ + maxZ) * 0.5];
        fornixBoxRadii = [
          Math.max(0.020, (maxX - minX) * 0.5 + 0.005),
          Math.max(0.024, (maxY - minY) * 0.5 + 0.006),
          Math.max(0.020, (maxZ - minZ) * 0.5 + 0.005),
        ];
      }

      const pelvicState: PelvicIllustrationState = {
        advance,
        effectiveDepth,
        vaultStretch: vaultState.value,
        cervixShift,
        uterusPitch,
        uterusPivot,
        tipPoint,
        tipDirection,
        propRigid: Boolean(profile.rigid),
        entryAngle: settings.angle,
        stiffness: settings.stiffness,
        strainPeak: active.maxStrain,
        riskIntensity,
        vaginalStrain: active.vaginalStrain,
        cervicalStrain: active.cervicalStrain,
        uterineStrain: active.uterineStrain,
        bladderPush: bladderState.value,
        rectumPush: rectumState.value,
        relaxation: relaxEnv.value,
        propAxis,
        propRadii,
        coilAxis,
        coilRadii,
        canalAxis,
        restCanalAxis: restCanalAxis.slice(),
        extensionOrigin: stations.at(-1)!.point,
        extensionDir,
        extensionCurveDir,
        // Uterus NEVER expands into a balloon or sleeve — uterineExpansion stays 0!
        uterineExpansion: 0,
        uterusBoxCenter: fornixBoxCenter,
        uterusBoxRadii: fornixBoxRadii,
      };

      const channelCount = 36;
      const channelCenters = new Float32Array(channelCount * 3);
      const livePathSpan = Math.max(restLength, effectiveDepth);
      for (let i = 0; i < channelCount; i++) {
        const s = (i / (channelCount - 1)) * livePathSpan;
        const p = profile.rigid
          ? add(entry.point, mul(entryDir, s))
          : samplePelvicPath(pathNodes, stations, s, settings.angle).point;
        channelCenters[i * 3] = p[0];
        channelCenters[i * 3 + 1] = p[1];
        channelCenters[i * 3 + 2] = p[2];
      }

      const contactOutline = new Float32Array(OUTLINE_ROWS * OUTLINE_SIDES * 3);
      for (let row = 0; row < OUTLINE_ROWS; row++) {
        const u = row / (OUTLINE_ROWS - 1);
        const stIdx = Math.round(u * (stations.length - 1));
        const sArc = u * liveCanalEnd;
        const sample = samplePelvicPath(pathNodes, stations, sArc, settings.angle);
        const binorm = cross(sample.tangent, sample.normal);
        const rLive = restRadii[stIdx] + wall[stIdx];
        for (let side = 0; side < OUTLINE_SIDES; side++) {
          const theta = (side / OUTLINE_SIDES) * Math.PI * 2;
          const pt = add(sample.point, add(mul(sample.normal, rLive * Math.cos(theta)), mul(binorm, rLive * Math.sin(theta))));
          const idx = (row * OUTLINE_SIDES + side) * 3;
          contactOutline[idx] = pt[0];
          contactOutline[idx + 1] = pt[1];
          contactOutline[idx + 2] = pt[2];
        }
      }

      const pelvicLandmarks = new Float32Array(pelvic.markers.length * 3);
      pelvic.markers.forEach((marker, idx) => {
        let pt: V3 = marker.point;
        if (marker.id === 'entry') {
          pt = marker.point;
        } else if (marker.id === 'posterior-fornix') {
          // Posterior fornix landmark tracks the actual live tented apex of the posterior fornix!
          pt = effectiveDepth > restLength ? tipPoint : samplePelvicPath(pathNodes, stations, restLength, settings.angle).point;
        } else if (marker.id === 'anterior-fornix' || marker.id === 'lateral-fornix') {
          pt = rotatePitch(marker.point, uterusPivot, uterusPitch * 0.75, mul(cervixShift, 0.75));
        } else {
          // External os, internal os, and uterine fundus move strictly as an INTACT ~7.5 cm organ!
          pt = rotatePitch(marker.point, uterusPivot, uterusPitch, cervixShift);
        }
        pelvicLandmarks[idx * 3] = pt[0];
        pelvicLandmarks[idx * 3 + 1] = pt[1];
        pelvicLandmarks[idx * 3 + 2] = pt[2];
      });

      const cervicalReference = new Float32Array(cervicalRefStations.length * 3);
      cervicalRefStations.forEach((st, idx) => {
        const pt = rotatePitch(st.point, uterusPivot, uterusPitch, cervixShift);
        cervicalReference[idx * 3] = pt[0];
        cervicalReference[idx * 3 + 1] = pt[1];
        cervicalReference[idx * 3 + 2] = pt[2];
      });

      // Subtle, realistic lower-abdominal contour driven by the anteriorly-displaced uterus + deep posterior fornix tip
      let abdomen = new Float32Array();
      let bulge = 0;
      if (anatomy.abdomen) {
        const pts = anatomy.abdomen.points;
        abdomen = new Float32Array(pts.length);
        const displacedFundus = rotatePitch(pelvic.markers.find(m => m.id === 'fundus')?.point ?? [entry.point[0], 0.84, -0.045], uterusPivot, uterusPitch, cervixShift);
        const bulgeAmp = Math.min(0.018,
          shiftZPos.value * 0.28 + bladderState.value * 0.16 + Math.min(0.008, vaultState.value * 0.018));
        if (bulgeAmp > 1e-5) {
          const sourceY = hasDeepFornix ? Math.min(0.96, (displacedFundus[1] + tipPoint[1]) * 0.5) : displacedFundus[1];
          const sourceX = displacedFundus[0];
          for (let i = 0; i < pts.length; i++) {
            const p = pts[i];
            const nx = (p[0] - sourceX) / 0.052;
            const ny = (p[1] - sourceY) / 0.058;
            const disp = bulgeAmp * Math.exp(-0.5 * (nx * nx + ny * ny));
            abdomen[i] = disp;
            if (disp > bulge) bulge = disp;
          }
        }
      }

      const dominantOrgan = inside > 0 ? 'vagina' : 'outside';
      // Tip NEVER enters the uterus — stays strictly in vagina or tented posterior fornix!
      const tipOrgan = inside <= 0 ? 'outside' : effectiveDepth >= restLength * 0.85 ? 'fornix' : 'vagina';
      const phase = inside <= 0 && bulge < 0.0002 && vaultState.value < 0.0002
        ? '静息'
        : blocked
          ? '达到限位'
          : fullyInside
            ? '后穹窿极限延展 · 子宫原形前移（余段 0 mm）'
            : active.fornixTent > 0.015
              ? '后穹窿延展与子宫前上推移'
              : direction > 0
                ? '推进与腔壁扩张'
                : '退出与组织回弹';

      const boneClearance = Math.max(0.0016, 0.0095 - Math.min(0.0075, Math.min(0.08, vaultState.value) * 0.06 + peakWall * 0.35));

      return {
        advance,
        requested,
        inside,
        outside,
        fullyInside,
        pose,
        field,
        force: active.force,
        elasticForce: active.elasticForce,
        bendingForce: active.bendingForce,
        frictionForce: active.frictionForce,
        dominantOrgan,
        normalForce: active.normalForce,
        elasticEnergy: elasticEnergy + active.elastic * 0.35,
        bendingEnergy: active.bending,
        blocked,
        limit,
        exceeded,
        strain: active.maxStrain,
        tipOrgan,
        phase,
        residual: 0,
        abdomen,
        bulge,
        pathLength: livePathSpan,
        channelCenters,
        contactOutline,
        pelvicLandmarks,
        cervicalReference,
        boneClearance,
        rodResidual: 0,
        volumeRatio: 1,
        pelvicState,
      };
    },
  };
}
