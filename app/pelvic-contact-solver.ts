import { add, clamp, dot, length, mul, sub, unit } from './contact-math.ts';
import { entranceDirection, profileRadius, profileVolume } from './contact-profile.ts';
import { PelvicElasticSystem } from './pelvic-elastic-system.ts';
import { bindPelvicSurfaces } from './pelvic-contact-surface.ts';
import { pelvicRimRadiusLimit, pelvicWallAreas, pelvicWallGeometry, PELVIC_ROWS as ROWS, PELVIC_SIDES as SIDES } from './pelvic-wall-geometry.ts';
import { PelvicDisplayContactSurface, pelvicDisplayContactSamples } from './pelvic-display-contact.ts';
import { PelvicRodQuery, pelvicSegmentRadii } from './pelvic-rod-query.ts';
import { createPelvicRegionalSupport } from './pelvic-regional-support.ts';
import { createPelvicApicalBody } from './pelvic-apical-body.ts';
import { createPelvicOrganBody } from './pelvic-organ-body.ts';
import { createBoneField } from './pelvic-bone-query.ts';
import { PelvicBoneContact } from './pelvic-bone-contact.ts';
import { pelvicRigidClearance } from './pelvic-rigid-clearance.ts';
import { solvePelvicCoupled } from './pelvic-coupled-solve.ts';
import { PELVIC_ACTIVE_CONTACT_HALO, type PelvicConstraint, type PelvicConstraintSink } from './pelvic-constraint-system.ts';
import { pelvicEntranceConstraints } from './pelvic-kinematic-constraints.ts';
import { PelvicRodContact } from './pelvic-rod-contact.ts';
import { PelvicFeatureReactions } from './pelvic-feature-reactions.ts';
import type { ContactAnatomy, ContactFrame, ContactLoading, ContactProfile, ContactRoute, ContactSettings, V3 } from './contact-types.ts';

const DT = 1 / 120, CONTACT_TOLERANCE = 0.0001;

/** Numerical feasibility is independent of the uncalibrated material model's domain. */
export function pelvicConstraintLimit(state: { finite: boolean; volume: number; residual: number;
  rodResidual: number; strainRatio: number; boneClearance?: number }): ContactFrame['limit'] {
  if (!state.finite || state.volume <= 0 || !Number.isFinite(state.residual) || state.residual > CONTACT_TOLERANCE ||
    !Number.isFinite(state.rodResidual) || state.rodResidual > 0.001 || (state.boneClearance ?? Infinity) < -2e-7 ||
    Number.isNaN(state.boneClearance) || !Number.isFinite(state.volume) || !Number.isFinite(state.strainRatio)) return 'solver';
  return state.strainRatio > 1 + 1e-9 ? 'strain' : null;
}

export function createPelvicContactSolver(anatomy: ContactRoute, profile: ContactProfile, settings: ContactSettings, loading: ContactLoading, checkpoint?: () => void) {
  if (!anatomy.pelvic || !anatomy.parts) throw new Error('Pelvic surface data unavailable');
  const system = new PelvicElasticSystem(), source = anatomy.stations, entry = source[0];
  const direction = entranceDirection(source, settings.angle), normal = unit(sub(entry.normal, mul(direction, dot(entry.normal, direction))));
  const { rows, inner } = pelvicWallGeometry(source, anatomy.pelvic.sections!, anatomy.pelvic.fornix);
  const areas = pelvicWallAreas(inner, false), rest: V3[] = [], shell: number[][] = [];
  const perimeters = rows.map((_station, row) => inner.slice(row * SIDES, (row + 1) * SIDES).reduce((sum, point, side, ring) => sum + length(sub(point, ring[(side + 1) % SIDES])), 0));
  const spans = rows.map((_station, row) => areas.slice(row * SIDES, (row + 1) * SIDES).reduce((sum, area) => sum + area, 0) / perimeters[row]);
  rows.forEach((station, row) => {
    shell[row] = [];
    for (let side = 0; side < SIDES; side++) {
      const point = inner[row * SIDES + side];
      rest.push(point);
      const node = system.add(point, 1000 * station.thickness * areas[row * SIDES + side]);
      shell[row].push(node);
    }
  });
  shell.forEach((nodes, row) => nodes.forEach((node, side) => {
    const station = rows[row], nextSide = (side + 1) % SIDES;
    const width = length(sub(rest[nodes[nextSide]], rest[node]));
    const materialWidth = Math.max(width, (anatomy.pelvic!.materialPerimeters?.[source.indexOf(station)] ?? anatomy.pelvic!.materialPerimeter) / SIDES);
    const young = station.young * settings.stiffness;
    system.edge(node, nodes[nextSide], young * station.thickness * spans[row] / materialWidth, { length: materialWidth, tensionOnly: true });
    if (row) {
      const axialLength = Math.max(rows[row].arc - rows[row - 1].arc, length(sub(rest[shell[row - 1][side]], rest[node]))), span = Math.max(1e-6, axialLength);
      system.edge(shell[row - 1][side], node, young * station.thickness * width / span, { length: axialLength, tensionOnly: true });
      const diagonal = Math.max(length(sub(rest[shell[row - 1][side]], rest[nodes[nextSide]])),
        length(sub(rest[shell[row - 1][nextSide]], rest[node])), Math.hypot(span, materialWidth));
      system.edge(shell[row - 1][side], nodes[nextSide], young * station.thickness * width / span * 0.175, { length: diagonal, tensionOnly: true });
      system.edge(shell[row - 1][nextSide], node, young * station.thickness * width / span * 0.175, { length: diagonal, tensionOnly: true });
      if (row > 1) system.bend(shell[row - 2][side], shell[row - 1][side], node, young * station.thickness ** 3 * width / (12 * span ** 3));
    }
  }));
  // The collar is shared with the authored cervical tissue; no disk or diametral fibers span its canal.
  const collar = shell.at(-1)!;
  const shellCount = rest.length;
  const apical = createPelvicApicalBody(system, anatomy as ContactAnatomy, collar, settings.stiffness);
  const support = createPelvicRegionalSupport(system, anatomy as ContactAnatomy, shell, settings.stiffness, apical.nodes);
  const boneField = createBoneField(anatomy.parts);
  const organBodies = ['bladder', 'rectum'].flatMap(id => {
    const part = anatomy.parts!.find(part => part.id === id);
    return part ? [createPelvicOrganBody(system, part, shell, support.bind, 10000, settings.stiffness)] : [];
  });
  const rodFirst = system.inverseMass.length, rodCount = Math.min(49, Math.max(17, Math.ceil(profile.length / 0.009) + 1));
  const spacing = profile.length / (rodCount - 1), rod: number[] = [];
  let command = -0.018;
  for (let index = 0; index < rodCount; index++) {
    rod.push(system.add(add(entry.point, mul(direction, command - profile.length + index * spacing)),
      profile.rigid || index < 2 ? 0 : 1000 * profileVolume(profile, (index - 0.5) * spacing, (index + 0.5) * spacing)));
    if (index) system.edge(rod[index - 1], rod[index]);
    if (index > 1) {
      const inertia = Math.PI * Math.max(0.001, profileRadius(profile, (index - 1) * spacing)) ** 4 / 4;
      system.bend(rod[index - 2], rod[index - 1], rod[index], settings.rodYoung * inertia / spacing ** 3);
    }
  }
  const rodMasses = rod.map(node => system.inverseMass[node]);
  let rodContact = new PelvicRodContact(system, rod);
  const surfaces = bindPelvicSurfaces(anatomy as ContactAnatomy, rows, rest, support, apical,
    organBodies.map(body => body.id), () => {
      const result = apical.surfaces();
      for (const body of organBodies) for (const [id, points] of body.surfaces()) result.set(id, points);
      return result;
    });
  const displayContact = new PelvicDisplayContactSurface(rows);
  displayContact.update(system.positions);
  const wallSamples = pelvicDisplayContactSamples(displayContact, false);
  const boneContact = new PelvicBoneContact(boneField, wallSamples);
  let measuredBonePositions: number[] = [], measuredBoneGap = Infinity;
  const readBoneGap = () => {
    if (measuredBonePositions.length === rodFirst * 3 && measuredBonePositions.every((value, at) => value === system.positions[at])) return measuredBoneGap;
    measuredBonePositions = system.positions.slice(0, rodFirst * 3);
    return measuredBoneGap = apical.contact.minimumBoneClearance(system, boneField, boneContact.minimumClearance(system));
  };
  const restingBoneClearance = Math.min(boneContact.query(system).clearance, apical.contact.queryBones(system, boneField));
  const wallThicknessBound = Math.max(...wallSamples.map(sample => sample.thicknessBound)), wallBroadphase = new Uint8Array(wallSamples.length);
  const wallReactions = new PelvicFeatureReactions(wallSamples.length), wallLambda = wallReactions.totals;
  const wallForces = new Float64Array(wallSamples.length);
  const allSamples = wallSamples.map((_sample, index) => index);
  let lastRootReaction: V3 = [0, 0, 0], lastNormal = 0, lastResidual = 0;
  let boneClearance = Infinity, organReadings: { id: string; active: number; force: number }[] = [];
  let timeStep = DT;
  let motionSign = 1;
  let integratedTime = 0;
  const tissueEdges = system.edges.filter(edge => edge.a < shellCount && edge.b < shellCount);
  for (const edge of tissueEdges) {
    const limit = Math.min(rows[Math.floor(edge.a / SIDES)].strainLimit, rows[Math.floor(edge.b / SIDES)].strainLimit);
    system.limitLength(edge.a, edge.b, edge.rest * (1 + limit) * (1 - 1e-12));
  }
  const entryMaximumPerimeter = system.lengthLimits.filter(limit => limit.a < SIDES && limit.b < SIDES).reduce((sum, limit) => sum + limit.maximum, 0);
  const entryRadiusLimit = pelvicRimRadiusLimit(entryMaximumPerimeter, SIDES);
  const minimumWallThickness = Math.min(...rows.map(row => row.thickness));
  const rodEdges = system.edges.filter(edge => edge.a >= rodFirst);
  const rodLengthResidual = () => rodEdges.reduce((maximum, edge) => Math.max(maximum,
    Math.abs(length(sub(system.point(edge.a), system.point(edge.b))) / edge.rest - 1)), 0);
  const strainRatio = () => tissueEdges.reduce((maximum, edge) => {
    const limit = Math.min(rows[Math.floor(edge.a / SIDES)].strainLimit, rows[Math.floor(edge.b / SIDES)].strainLimit);
    return Math.max(maximum, (length(sub(system.point(edge.a), system.point(edge.b))) / edge.rest - 1) / limit);
  }, apical.strainRatio());

  const center = (row: number): V3 => {
    let x = 0, y = 0, z = 0;
    for (const node of shell[row]) { const at = node * 3; x += system.positions[at]; y += system.positions[at + 1]; z += system.positions[at + 2]; }
    return [x * (1 / SIDES), y * (1 / SIDES), z * (1 / SIDES)];
  };
  function pinRod(depth: number) {
    rod.forEach((node, index) => {
      const arc = depth - profile.length + index * spacing;
      // The external shaft is held along the feed direction; the internal shaft bends freely.
      const guided = profile.rigid || index < 2 || arc < -0.005;
      system.inverseMass[node] = guided ? 0 : rodMasses[index];
      if (guided) system.pin(node, add(entry.point, mul(direction, arc)));
    });
  }
  const rodPoints = rod.map(node => system.point(node)), rodQuery = new PelvicRodQuery(rodPoints, spacing, normal);
  rodQuery.setRadii(pelvicSegmentRadii(profile, rodCount - 1));
  function refreshRod() {
    const changed: number[] = [];
    rod.forEach((node, index) => {
      const at = node * 3;
      if (rodPoints[index][0] === system.positions[at] && rodPoints[index][1] === system.positions[at + 1] && rodPoints[index][2] === system.positions[at + 2]) return;
      rodPoints[index][0] = system.positions[at]; rodPoints[index][1] = system.positions[at + 1]; rodPoints[index][2] = system.positions[at + 2];
      changed.push(index);
    });
    if (changed.length) rodQuery.refreshMany(changed);
  }
  function contacts(solve: boolean, refresh = false, penetrationsOnly = false, collect?: PelvicConstraintSink) {
    checkpoint?.();
    displayContact.update(system.positions);
    let residual = 0, normalForce = 0, wallResidual = 0, worstWall = -1;
    const root: V3 = [0, 0, 0], broadphase: V3 = [0, 0, 0];
    if (!solve) wallForces.fill(0);
    wallBroadphase.fill(0);
    refreshRod();
    // Detect the complete wall candidate set before any contact correction can move shared tissue or rod nodes.
    for (const index of allSamples) {
      if (index % 256 === 0) checkpoint?.();
      const sample = wallSamples[index];
      if (sample.broadphaseSource !== undefined) continue;
      wallBroadphase[index] = rodQuery.near(sample.broadphasePoint(system.positions, broadphase), 0.002 + wallThicknessBound + 1e-12) ? 1 : 2;
    }
    allSamples.forEach(index => {
      if (index % 256 === 0) checkpoint?.();
      const sample = wallSamples[index];
      // Inner and outer copies share the pre-sweep candidate result. Positive multipliers always receive release correction.
      const source = sample.broadphaseSource ?? index;
      if (wallLambda[index] > 0) wallBroadphase[source] = 1;
      if (wallLambda[index] === 0 && wallBroadphase[source] === 2) return;
      const midpoint = sample.point(system.positions);
       const hits = rodQuery.contacts(midpoint, profile, sample.segment,
          wallLambda[index] > 0 ? Infinity : collect ? PELVIC_ACTIVE_CONTACT_HALO : 0);
      if (!collect) wallReactions.retain(index, hits.map(hit => hit.segment));
      if (!hits.length) return;
      sample.segment = hits[0].segment;
      for (const hit of hits) {
        const previous = wallReactions.get(index, hit.segment);
         const gap = hit.gap;
         if (gap >= (collect ? PELVIC_ACTIVE_CONTACT_HALO : 0) && (previous === 0 || solve && penetrationsOnly)) continue;
        const [gradient, ...rodGradients] = hit.gradients, rodNodes = hit.nodes.map(node => rod[node]);
        if (solve) {
          const count = sample.tissueNodes.length;
          sample.projectGradient(gradient, !!collect);
          const nodes = [...sample.tissueNodes, ...rodNodes], gradients = [...sample.gradients.slice(0, count), ...rodGradients];
          if (collect) collect({ nodes, gradients: gradients.map(value => [...value] as V3),
            gap, lambda: previous, unilateral: true, commit: value => { wallReactions.set(index, hit.segment, value); } });
          else {
            wallReactions.set(index, hit.segment, rodContact.solve(nodes, gradients, gap, previous, profile.rigid ? 1 : 0.65, 0.0005));
            if (rodNodes.some(node => system.inverseMass[node])) refreshRod();
          }
          continue;
        }
        residual = Math.max(residual, -gap);
        if (-gap > wallResidual) { wallResidual = -gap; worstWall = index; }
        const force = system.constraintForce(previous);
        wallForces[index] += force * length(gradient);
        normalForce += force * length(gradient);
        rodNodes.forEach((node, slot) => {
          if (system.inverseMass[node] === 0) for (let axis = 0; axis < 3; axis++) root[axis] += force * rodGradients[slot][axis];
        });
      }
    });
    const embedded = apical.contact.query({ system, rod, points: rodPoints, profile, query: rodQuery, contact: rodContact,
      solve, refresh, penetrationsOnly, updateRod: refreshRod, collect });
    residual = Math.max(residual, embedded.residual); normalForce += embedded.normalForce;
    for (let axis = 0; axis < 3; axis++) root[axis] += embedded.root[axis];
    return { residual: Math.max(0, residual), normalForce, root, wallResidual, embeddedResidual: embedded.residual, worstWall };
  }
  function rootReaction() {
    // A rejected trial may change the next integration step. Retained multipliers belong to the restored accepted step.
    const reaction = [...lastRootReaction] as V3;
    for (const edge of system.edges) {
      const gradient = unit(sub(system.point(edge.b), system.point(edge.a)));
      for (const [node, sign] of [[edge.a, -1], [edge.b, 1]]) if (rod.includes(node) && system.inverseMass[node] === 0) {
        for (let axis = 0; axis < 3; axis++) reaction[axis] += sign * gradient[axis] * system.constraintForce(edge.lambda);
      }
    }
    for (const bend of system.bends) for (const [node, factor] of [[bend.a, 1], [bend.b, -2], [bend.c, 1]]) {
      if (rod.includes(node) && system.inverseMass[node] === 0) for (let axis = 0; axis < 3; axis++) reaction[axis] += factor * system.constraintForce(bend.lambda[axis]);
    }
    return Math.max(0, -dot(reaction, direction) * motionSign);
  }
  function collectConstraints() {
    const constraints: PelvicConstraint[] = [], collect: PelvicConstraintSink = row => { constraints.push(row); };
    contacts(true, true, false, collect);
    boneContact.query(system, row => {
      collect({ nodes: [...row.nodes], gradients: row.gradients.map(value => [...value] as V3), gap: row.gap,
        lambda: row.lambda, unilateral: true, commit: row.commit });
      return row.lambda;
    }, true);
    apical.contact.queryBones(system, boneField, collect);
    for (const body of organBodies) body.query(false, collect);
    for (const limit of system.lengthLimits) {
      const offset = sub(system.point(limit.b), system.point(limit.a)), distance = length(offset), gap = limit.maximum - distance;
      if (gap > 0.002 && limit.lambda === 0) continue;
      const normal = mul(offset, 1 / Math.max(1e-12, distance));
      collect({ nodes: [limit.a, limit.b], gradients: [normal, mul(normal, -1)], gap, lambda: limit.lambda,
        unilateral: true, commit: value => { limit.lambda = value; } });
    }
    for (const edge of system.edges) if (edge.compliance === 0 && system.inverseMass[edge.a] + system.inverseMass[edge.b] > 0) {
      const offset = sub(system.point(edge.b), system.point(edge.a)), distance = length(offset), normal = mul(offset, 1 / Math.max(1e-12, distance));
      collect({ nodes: [edge.a, edge.b], gradients: [mul(normal, -1), normal], gap: distance - edge.rest,
        lambda: edge.lambda, unilateral: false, commit: value => { edge.lambda = value; } });
    }
    constraints.push(...pelvicEntranceConstraints(system, shell[0], entry));
    return constraints;
  }
  let lastEquilibrium = true;
  let lastSolve: ReturnType<typeof solvePelvicCoupled> | undefined;
  let lastPrediction: number[] = [];
  let solveTrace: Record<string, number | boolean | string>[] = [];
  let rejectedTrial: { depth: number; result: typeof lastSolve; residual: number; strain: number; bone: number;
    trace: Record<string, number | boolean | string>[] } | undefined;
  const diagnosticsEnabled = Boolean((globalThis as { __pelvicDiagnostic?: unknown }).__pelvicDiagnostic);
  let trialStart: { depth: number; before: ReturnType<typeof snapshot> } | undefined;
  let frameStart: { requested: number; dt: number; before: ReturnType<typeof snapshot> } | undefined;
  let boundaryWitness: ReturnType<typeof pelvicRigidClearance>;
  function advance(depth: number) {
    integratedTime += timeStep;
    if (depth <= 0 && system.positions.slice(0, rodFirst * 3).every((value, index) => Math.abs(value - system.rest[index]) < 1e-10) &&
      system.previous.slice(0, rodFirst * 3).every((value, index) => Math.abs(value - system.positions[index]) < 1e-10)) {
      rod.forEach((node, index) => system.pin(node, add(entry.point, mul(direction, depth - profile.length + index * spacing))));
      lastEquilibrium = true; lastResidual = 0; lastNormal = 0; lastRootReaction = [0, 0, 0];
      boneClearance = restingBoneClearance; organReadings = []; return;
    }
    // Warm starts retain forces, not impulses from a differently sized integration step.
    const scale = (timeStep / system.previousStep) ** 2;
    const materialMultipliers = system.lengthLimits.map(limit => limit.lambda * scale);
    const rodMultipliers = rodEdges.map(edge => edge.lambda * scale);
    system.predict(timeStep); pinRod(depth);
    system.lengthLimits.forEach((limit, index) => { limit.lambda = materialMultipliers[index]; });
    rodEdges.forEach((edge, index) => { edge.lambda = rodMultipliers[index]; });
    wallReactions.scale(scale);
    for (const values of [apical.contact.lambda, apical.contact.boneLambda,
      boneContact.lambda, ...organBodies.map(body => body.lambda)]) {
      for (let index = 0; index < values.length; index++) values[index] *= scale;
    }
    solveTrace = []; lastSolve = undefined;
    lastPrediction = [...system.positions];
    // Keep the inertial target in the objective, but start Newton from the last accepted
    // tissue configuration. An extrapolated guess can cross bone/material boundaries and
    // make its first linearized constraint set infeasible even when this step is feasible.
    for (let index = 0; index < rodFirst * 3; index++) system.positions[index] = system.previous[index];
    const equilibrium = solvePelvicCoupled({ system, predicted: lastPrediction, dt: timeStep, constraints: collectConstraints, checkpoint,
      trace: data => { solveTrace.push(data); } });
    lastSolve = equilibrium; lastEquilibrium = equilibrium.converged;
    const result = contacts(false);
    lastResidual = result.residual; lastNormal = result.normalForce; lastRootReaction = result.root;
    boneClearance = Math.min(boneContact.query(system).clearance, apical.contact.queryBones(system, boneField));
    organReadings = organBodies.map(body => body.reading());
  }
  function snapshot() { return { positions: [...system.positions], previous: [...system.previous], inverseMass: [...system.inverseMass], previousStep: system.previousStep,
    command, integratedTime, lastEquilibrium, wallLambda: wallLambda.slice(), wallFeatureLambda: wallReactions.snapshot(), embeddedLambda: apical.contact.lambda.slice(),
    boneLambda: boneContact.lambda.slice(), embeddedBoneLambda: apical.contact.boneLambda.slice(), organLambda: organBodies.map(body => body.lambda.slice()),
    edges: system.edges.map(edge => edge.lambda), bends: system.bends.map(bend => [...bend.lambda] as V3),
    anchors: system.anchors.map(anchor => [...anchor.lambda] as V3), couplings: system.couplings.map(item => [...item.lambda] as V3),
    volumes: system.volumes.map(item => item.lambda), lengthLimits: system.lengthLimits.map(item => item.lambda),
    boneClearance, organReadings: organReadings.map(reading => ({ ...reading })),
    lastResidual, lastNormal, lastRootReaction: [...lastRootReaction] as V3, timeStep }; }
  function restore(state: ReturnType<typeof snapshot>) {
    if (!state.wallFeatureLambda || state.wallLambda.length !== wallLambda.length || state.boneLambda.length !== boneContact.lambda.length) {
      throw new Error('Pelvic contact snapshot topology does not match the current solver');
    }
    system.positions.splice(0, system.positions.length, ...state.positions); system.previous.splice(0, system.previous.length, ...state.previous);
    system.inverseMass.splice(0, system.inverseMass.length, ...state.inverseMass);
    system.previousStep = state.previousStep; command = state.command; integratedTime = state.integratedTime; lastEquilibrium = state.lastEquilibrium;
    wallReactions.restore(state.wallFeatureLambda);
    apical.contact.lambda = state.embeddedLambda.slice();
    boneContact.lambda = state.boneLambda.slice();
    apical.contact.boneLambda = state.embeddedBoneLambda.slice();
    organBodies.forEach((body, index) => { body.lambda.set(state.organLambda[index]); });
    boneClearance = state.boneClearance; organReadings = state.organReadings;
    system.edges.forEach((edge, index) => { edge.lambda = state.edges[index]; });
    system.bends.forEach((bend, index) => { bend.lambda = [...state.bends[index]]; });
    system.anchors.forEach((anchor, index) => { anchor.lambda = [...state.anchors[index]]; });
    system.couplings.forEach((item, index) => { item.lambda = [...state.couplings[index]]; });
    system.volumes.forEach((item, index) => { item.lambda = state.volumes[index]; });
    system.lengthLimits.forEach((item, index) => { item.lambda = state.lengthLimits[index]; });
    lastResidual = state.lastResidual; lastNormal = state.lastNormal; lastRootReaction = state.lastRootReaction; timeStep = state.timeStep;
  }
  function hold(duration: number): ContactFrame['limit'] {
    if (duration <= 1e-12) return null;
    const steps = Math.max(1, Math.ceil(duration / DT)), interval = duration / steps;
    for (let step = 0; step < steps; step++) {
      // Holding must integrate the same constrained dynamics; failure cannot silently freeze old tissue.
      if (integrateSubstep(command, interval, 0, false)) return 'solver';
    }
    return null;
  }
  function constraintLimit() {
    if (!lastEquilibrium) return 'solver';
    return pelvicConstraintLimit({ finite: system.positions.every(Number.isFinite), volume: system.minimumVolumeRatio(),
      residual: lastResidual, rodResidual: rodLengthResidual(), strainRatio: strainRatio(), boneClearance });
  }
  function integrateSubstep(depth: number, duration: number, subdivision = 0, checkDrive = true): ContactFrame['limit'] {
    checkpoint?.();
    timeStep = duration;
    const before = snapshot();
    if (diagnosticsEnabled) trialStart = { depth, before };
    advance(depth);
    const mechanical = constraintLimit(), reaction = rootReaction() + settings.friction * lastNormal;
    const failure = mechanical ?? (checkDrive && loading === 'force' && reaction > settings.drive ? 'force' : null);
    if (!failure) { command = depth; return null; }
    rejectedTrial = { depth, result: lastSolve, residual: lastResidual, strain: strainRatio(), bone: boneClearance, trace: solveTrace.slice(-4) };
    restore(before);
    if (failure === 'solver' && subdivision < 6 && duration > DT / 64) {
      const middle = command + (depth - command) / 2;
      const first = integrateSubstep(middle, duration / 2, subdivision + 1, checkDrive);
      const second = first ?? integrateSubstep(depth, duration / 2, subdivision + 1, checkDrive);
      if (!second) return null;
      restore(before);
      return second;
    }
    return failure;
  }
  function packPose() {
    refreshRod();
    return rodQuery.pose(profile);
  }
  // Explicit diagnostic hook for complete frame replay, including reaction and velocity history.
  (globalThis as { __pelvicDiagnostic?: (value: unknown) => void }).__pelvicDiagnostic?.({ system, wallSamples, boneField,
    apicalNodes: apical.nodes, organNodes: organBodies.flatMap(body => body.nodes), rodNodes: rod,
    read: () => contacts(false), constraints: collectConstraints,
    trial: () => ({ predicted: lastPrediction, dt: timeStep, ...trialStart }),
    frame: () => frameStart, snapshot, restore, obstruction: () => boundaryWitness,
    clock: () => integratedTime,
    equilibrium: () => ({ ...lastSolve, trace: solveTrace.slice(-4) }), rejected: () => rejectedTrial,
    boneReport: () => {
      let worst = { gap: Infinity, index: -1, nodes: [] as number[], weights: [] as number[], thicknessBound: 0, pinned: false, gradients: [] as V3[] };
      wallSamples.forEach((sample, index) => {
        const point = sample.point(system.positions);
        for (const bone of boneField.bones) {
          const hit = boneField.query(point, 0.002, bone.id)[0];
          if (hit && hit.gap < worst.gap) worst = { gap: hit.gap, index, nodes: sample.nodes, weights: sample.weights,
            thicknessBound: sample.thicknessBound, pinned: sample.tissueNodes.every(node => system.inverseMass[node] === 0), gradients: sample.gradients.slice(0, 3) };
        }
      });
      return worst;
    } });
  let stationary: { target: number; dt: number; frame: ContactFrame } | undefined;
  // Static anatomy length is a reference, not a capacity. Constraints determine any physical shortfall.
  const driveEnd = profile.length + 0.008;
  return { end: driveEnd, get elapsed() { return integratedTime; },
    step(requested: number, dt = 1 / 48): ContactFrame {
      checkpoint?.();
      if (!Number.isFinite(requested) || !Number.isFinite(dt) || dt <= 0) throw new Error('Invalid pelvic simulation step');
      boundaryWitness = undefined;
      if (diagnosticsEnabled) frameStart = { requested, dt, before: snapshot() };
      const intended = clamp(requested, -0.018, profile.length + 0.008);
      // A delayed drive keeps the physical clock and substep travel bound. It must not catch up by shrinking Δt toward zero.
      const travel = dt * 0.0015 / DT;
      const target = command + clamp(Math.min(intended, driveEnd) - command, -travel, travel);
      const steps = Math.max(1, Math.ceil(dt / DT), Math.ceil(Math.abs(target - command) / 0.0005));
      // Memoize only a deterministic failed trial from an exactly motionless state at the same target and time step.
      // First contact does not create this cache; changed travel or reversal recomputes the system.
      if (stationary?.target === target && stationary.dt === dt) { integratedTime += dt; return { ...stationary.frame, requested }; }
      stationary = undefined;
      rejectedTrial = undefined;
      const state = snapshot();
      motionSign = target >= command ? 1 : -1;
      timeStep = dt / steps;
      const duration = dt / steps;
      let blocked = false, limit: ContactFrame['limit'] = null;
      for (let step = 0; step < steps; step++) {
        const next = command + (target - command) / (steps - step);
        // A proven material incompatibility remains a stop under both loading modes.
        if (profile.rigid && settings.angle === 0 && next > 0 && next <= profile.length &&
          profileRadius(profile, profile.length - next) - CONTACT_TOLERANCE > entryRadiusLimit + 1e-12) {
          blocked = Math.abs(intended - command) > 1e-8; limit = hold(dt - step * duration) ?? 'strain'; break;
        }
        const obstruction = profile.rigid ? pelvicRigidClearance({ profile, depth: next, entry, direction, normal,
          thickness: minimumWallThickness, bones: boneField }) : undefined;
        if (obstruction) {
          boundaryWitness = obstruction;
          blocked = Math.abs(intended - command) > 1e-8;
          limit = hold(dt - step * duration) ?? 'boundary';
          break;
        }
        const failure = integrateSubstep(next, duration);
        if (failure) {
          const remaining = dt - step * duration;
          blocked = Math.abs(intended - command) > 1e-8; limit = failure;
          const heldFailure = hold(remaining);
          if (heldFailure) limit = 'solver';
          break;
        }
      }
      const pose = packPose(), field = new Float32Array(source.length * 4), centers = shell.map((_nodes, row) => center(row));
      let pathLength = 0, strain = 0;
      centers.forEach((point, index) => { if (index) pathLength += length(sub(point, centers[index - 1])); });
      const rowStrain = new Float64Array(ROWS);
      for (const edge of tissueEdges) {
        const a = Math.floor(edge.a / SIDES), b = Math.floor(edge.b / SIDES);
        const extension = length(sub(system.point(edge.a), system.point(edge.b))) / edge.rest - 1;
        rowStrain[a] = Math.max(rowStrain[a], extension); rowStrain[b] = Math.max(rowStrain[b], extension);
      }
      contacts(false);
       const rowLoad = new Float64Array(ROWS), currentAreas = pelvicWallAreas(rest.map((_point, node) => system.point(node)), false);
      wallSamples.forEach((sample, index) => {
        if (wallForces[index] !== 0) sample.nodes.forEach((node, at) => { rowLoad[Math.floor(node / SIDES)] += wallForces[index] * sample.weights[at]; });
      });
      const rowPressure = rows.map((_station, row) => rowLoad[row] / Math.max(1e-9, currentAreas.slice(row * SIDES, (row + 1) * SIDES).reduce((sum, area) => sum + area, 0)));
      source.forEach((station, index) => {
        const row = Math.min(ROWS - 1, Math.round(index / (source.length - 1) * (ROWS - 1)));
        strain = Math.max(strain, rowStrain[row]);
        field.set([rowStrain[row] * station.radius, 0, station.radius, rowPressure[row]], index * 4);
      });
      let inside = 0, clearance = Infinity;
      for (let index = 0; index < rod.length - 1; index++) {
        const a = dot(sub(system.point(rod[index]), entry.point), entry.tangent), b = dot(sub(system.point(rod[index + 1]), entry.point), entry.tangent);
        inside += spacing * (a >= 0 && b >= 0 ? 1 : a < 0 && b < 0 ? 0 : a >= 0 ? a / (a - b) : b / (b - a));
      }
      profile.rings.forEach((ring, index) => {
        const point = Array.from(pose.subarray(index * 9, index * 9 + 3)) as V3;
        const n = Array.from(pose.subarray(index * 9 + 3, index * 9 + 6)) as V3, b = Array.from(pose.subarray(index * 9 + 6, index * 9 + 9)) as V3;
        clearance = Math.min(clearance, dot(sub(point, entry.point), entry.tangent) - ring.radius * Math.hypot(dot(n, entry.tangent), dot(b, entry.tangent)));
      });
      inside = clamp(inside, 0, profile.length);
      const frictionForce = settings.friction * lastNormal, elasticForce = rootReaction();
      const tip = system.point(rod.at(-1)!), tipOrgan = inside < 1e-7 ? 'outside' : length(sub(tip, centers.at(-1)!)) < 0.018 ? 'fornix' : 'vagina';
      const reference = apical.referenceGeometry();
      const fornixSides: Record<string, number> = { 'posterior-fornix': SIDES / 4, 'anterior-fornix': SIDES * 3 / 4, 'lateral-fornix': 0 };
      const pelvicLandmarks = new Float32Array(anatomy.pelvic!.markers.flatMap(marker => {
        const side = fornixSides[marker.id];
        if (side === undefined) return reference.landmarks.get(marker.id) ?? marker.point;
        const node = shell[ROWS - 4][side];
        return add(marker.point, sub(system.point(node), rest[node]));
      }));
      const frame: ContactFrame = { advance: command, requested, inside, outside: profile.length - inside, fullyInside: clearance >= -1e-7,
        pose, field, force: elasticForce + frictionForce, elasticForce, bendingForce: 0, frictionForce, dominantOrgan: inside > 0 ? 'vagina' : 'outside',
        normalForce: lastNormal, elasticEnergy: system.energy(), bendingEnergy: 0, blocked, limit,
        exceeded: strainRatio() > 1 ? 'strain' : elasticForce + frictionForce > settings.drive ? 'force' : null,
        strain, tipOrgan, phase: '', residual: lastResidual, ...support.abdomen(), pathLength,
         rodResidual: rodLengthResidual(), boneClearance: readBoneGap(), organContacts: organReadings,
        volumeRatio: system.minimumVolumeRatio(),
        vaultLoad: wallSamples.reduce((sum, sample, index) => wallForces[index] === 0 ? sum : sum + wallForces[index] *
          sample.nodes.reduce((weight, node, at) => weight + (node >= (ROWS - 7) * SIDES ? sample.weights[at] : 0), 0), 0),
        supportVolumeRatio: system.minimumVolumeRatio(),
        surfacePoints: surfaces(rest.map((_point, node) => system.point(node))), channelCenters: new Float32Array(centers.flat()),
        contactOutline: new Float32Array(rest.flatMap((_point, node) => system.point(node))), pelvicLandmarks, cervicalReference: reference.cervicalReference };
      if (blocked && system.positions.every((value, index) => value === state.positions[index] && value === state.previous[index] && value === system.previous[index])) {
        stationary = { target, dt, frame };
      }
      return frame;
    } };
}
