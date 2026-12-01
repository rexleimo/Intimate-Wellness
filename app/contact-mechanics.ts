import { clamp, dot, smooth } from './contact-math.ts';
import { contactPose, sampleContactPath, stationContact } from './contact-profile.ts';
import { createContactAbdominalResponse } from './contact-abdomen.ts';
import { createPelvicContactSolver } from './pelvic-contact-solver.ts';
import { createPelvicIllustrationSolver } from './pelvic-illustration-solver.ts';
import type { ContactComputationControl } from './contact-computation.ts';
import type { ContactRoute, ContactFrame, ContactLoading, ContactProfile, ContactSettings, ContactStation, ContactTimeline } from './contact-types.ts';

export const CONTACT_STEPS = 300;
export const CONTACT_HOLD_START = 160;
export const CONTACT_WITHDRAW_START = 190;
export const CONTACT_DT = 1 / 48;
export const CONTACT_TOLERANCE = 0.000025;
const SWEEP_STEP = 0.0005;
const BETA = 3;

/** Thin annular membrane stiffness: k = 2π E h ds / r, all inputs in SI units. */
export function radialStiffness(station: ContactStation, span: number, multiplier = 1) {
  return 2 * Math.PI * station.young * multiplier * station.thickness * span / station.radius;
}
export function membraneEnergy(displacement: number, radius: number, stiffness: number) {
  const strain = displacement / radius;
  return stiffness * displacement * displacement * (0.5 + BETA * strain * strain / 4);
}
export function membraneForce(displacement: number, radius: number, stiffness: number) {
  return stiffness * displacement * (1 + BETA * (displacement / radius) ** 2);
}

/** Exact free response of an overdamped mass-spring-dashpot, followed by unilateral contact projection. */
export function relaxContact(displacement: number, velocity: number, stiffness: number, mass: number, target: number, dt: number) {
  const damping = Math.max(stiffness * 0.18, 2.01 * Math.sqrt(stiffness * mass));
  const discriminant = Math.sqrt(damping * damping - 4 * stiffness * mass);
  const slow = -2 * stiffness / (damping + discriminant), fast = -(damping + discriminant) / (2 * mass);
  const a = (velocity - fast * displacement) / (slow - fast), b = displacement - a;
  const next = Math.max(0, a * Math.exp(slow * dt) + b * Math.exp(fast * dt));
  let speed = a * slow * Math.exp(slow * dt) + b * fast * Math.exp(fast * dt);
  if (target > next) return { displacement: target, velocity: Math.max(0, (target - displacement) / dt) };
  if (next < CONTACT_TOLERANCE && target === 0) return { displacement: 0, velocity: 0 };
  if (next === 0) speed = 0;
  return { displacement: next, velocity: speed };
}

function bendingCurvatures(stations: ContactStation[], angle: number) {
  if (angle === 0) return stations.map(station => station.curvature);
  const tangents = stations.map(station => sampleContactPath(stations, station.arc, angle).tangent);
  return stations.map((_station, index) => {
    const before = Math.max(0, index - 2), after = Math.min(stations.length - 1, index + 2);
    return Math.acos(clamp(dot(tangents[before], tangents[after]), -1, 1)) / Math.max(1e-8, stations[after].arc - stations[before].arc);
  });
}

export function createContactSolver(anatomy: ContactRoute, profile: ContactProfile, settings: ContactSettings, loading: ContactLoading = 'force', checkpoint?: () => void) {
  if (!profile.rings.length || profile.length <= 0 || Object.values(settings).some(value => !Number.isFinite(value)) ||
    settings.drive < 0 || settings.friction < 0 || settings.stiffness <= 0 || settings.rodYoung < 0) throw new Error('Invalid mechanical model inputs');
  if (anatomy.pelvic?.illustration) return createPelvicIllustrationSolver(anatomy, profile, settings, loading, checkpoint);
  if (anatomy.pelvic) return createPelvicContactSolver(anatomy, profile, settings, loading, checkpoint);
  const stations = anatomy.stations;
  const end = loading === 'force' ? anatomy.illustrationFrom ?? anatomy.length : anatomy.length;
  const moveAbdomen = createContactAbdominalResponse(anatomy), noAbdomen = new Float32Array();
  const spans = stations.map((station, index) => (stations[Math.min(stations.length - 1, index + 1)].arc - stations[Math.max(0, index - 1)].arc) / 2);
  const stiffness = stations.map((station, index) => radialStiffness(station, spans[index], settings.stiffness));
  const masses = stations.map((station, index) => Math.max(0.00001, 1000 * 2 * Math.PI * station.radius * station.thickness * spans[index]));
  const curvatures = bendingCurvatures(stations, settings.angle);
  const wall = new Float64Array(stations.length), velocity = new Float64Array(stations.length);
  let advance = -0.018;
  let stop: { advance: number; direction: number; limit: 'force' | 'strain' } | undefined;
  let lastContact: { advance: number; direction: number; value: ReturnType<typeof resistance> } | undefined;

  function evaluate(depth: number) {
    const activeStations = stations, activeCurvatures = curvatures;
    let elastic = 0, bending = 0, normalForce = 0, maxStrain = 0, strainExceeded = false;
    const overlaps = new Float64Array(stations.length), envelopes = new Float64Array(stations.length);
    const elasticTerms = new Float64Array(stations.length), bendingTerms = new Float64Array(stations.length);
    activeStations.forEach((station, index) => {
      const { radius, offset } = stationContact(activeStations, station, profile, depth, settings.angle);
      const envelope = radius > 0 ? radius + offset : 0;
      const overlap = Math.max(0, envelope - station.radius);
      overlaps[index] = overlap; envelopes[index] = envelope;
      const strain = overlap / station.radius;
      maxStrain = Math.max(maxStrain, strain);
      if (strain > station.strainLimit + 1e-7) strainExceeded = true;
      elasticTerms[index] = membraneEnergy(overlap, station.radius, stiffness[index]);
      elastic += elasticTerms[index];
      normalForce += membraneForce(overlap, station.radius, stiffness[index]);
      // Euler–Bernoulli bending energy, using the original local shaft radius.
      if (!profile.rigid && radius > 0) {
        const inertia = Math.PI * radius ** 4 / 4;
        const span = spans[index];
        bendingTerms[index] = 0.5 * settings.rodYoung * inertia * activeCurvatures[index] ** 2 * span;
        bending += bendingTerms[index];
      }
    });
    return { elastic, bending, normalForce, maxStrain, strainExceeded, overlaps, envelopes, elasticTerms, bendingTerms,
      stations: activeStations };
  }

  function resistance(depth: number, direction: number) {
    const current = evaluate(depth), epsilon = 0.00002;
    const beforeDepth = Math.max(-0.018, depth - epsilon), afterDepth = Math.min(end, depth + epsilon);
    const before = evaluate(beforeDepth), after = evaluate(afterDepth), span = afterDepth - beforeDepth;
    const elasticForce = direction * (after.elastic - before.elastic) / span;
    const bendingForce = direction * (after.bending - before.bending) / span;
    const frictionForce = settings.friction * current.normalForce;
    const force = Math.max(0, elasticForce + bendingForce) + frictionForce;
    return { ...current, force, elasticForce, bendingForce, frictionForce, before, after, span };
  }

  return {
    end,
    step(requested: number, dt = CONTACT_DT) {
      const target = clamp(requested, -0.018, end), direction = target >= advance ? 1 : -1;
      if (stop?.direction !== direction) stop = undefined;
      // Quasi-static bounds depend on position and direction, not the relaxation clock.
      const stopped = stop?.advance === advance && (target - advance) * direction > 1e-8 ? stop : undefined;
      let blocked = stopped !== undefined, limit: ContactFrame['limit'] = stopped?.limit ?? (requested > end ? 'boundary' : null);
      // Sweep the entire radius profile in sub-millimetre increments; never jump over a bead or a narrow opening.
      for (let sweep = 0; !blocked && Math.abs(target - advance) > 1e-8 && sweep < 3000; sweep++) {
        const candidate = advance + direction * Math.min(SWEEP_STEP, Math.abs(target - advance));
        const trial = resistance(candidate, direction);
        if (loading === 'prescribed' || (!trial.strainExceeded && trial.force <= settings.drive + 1e-7)) { advance = candidate; continue; }
        let low = 0, high = 1;
        for (let iteration = 0; iteration < 12; iteration++) {
          const fraction = (low + high) / 2, probe = resistance(advance + (candidate - advance) * fraction, direction);
          if (!probe.strainExceeded && probe.force <= settings.drive + 1e-7) low = fraction; else high = fraction;
        }
         advance += (candidate - advance) * low;
         blocked = true; limit = trial.strainExceeded ? 'strain' : 'force'; break;
      }
      if (blocked && (limit === 'force' || limit === 'strain')) stop = { advance, direction, limit };
      const contact = lastContact?.advance === advance && lastContact.direction === direction ? lastContact.value : resistance(advance, direction);
      lastContact = { advance, direction, value: contact };
      const forceExceeded = contact.force > settings.drive + 1e-7;
      const exceeded = contact.strainExceeded ? forceExceeded ? 'both' : 'strain' : forceExceeded ? 'force' : null;
      const field = new Float32Array(stations.length * 4);
      let residual = 0, peakStrain = 0, storedEnergy = 0, dominant = 0, dominantOrgan = 'outside';
      stations.forEach((station, index) => {
        const state = relaxContact(wall[index], velocity[index], stiffness[index], masses[index], contact.overlaps[index], dt);
        wall[index] = state.displacement; velocity[index] = state.velocity;
        storedEnergy += membraneEnergy(wall[index], station.radius, stiffness[index]);
        const contribution = limit === 'strain' ? contact.overlaps[index] / (station.radius * station.strainLimit) :
          Math.max(0, direction * (contact.after.elasticTerms[index] + contact.after.bendingTerms[index] -
            contact.before.elasticTerms[index] - contact.before.bendingTerms[index]) / contact.span) +
          settings.friction * membraneForce(contact.overlaps[index], station.radius, stiffness[index]);
        if (contribution > dominant) { dominant = contribution; dominantOrgan = station.organ; }
        residual = Math.max(residual, contact.envelopes[index] - station.radius - wall[index]);
        peakStrain = Math.max(peakStrain, wall[index] / station.radius);
        const touching = contact.envelopes[index] > station.radius && wall[index] - contact.overlaps[index] <= CONTACT_TOLERANCE;
        const pressure = touching ? membraneForce(wall[index], station.radius, stiffness[index]) /
          Math.max(1e-10, 2 * Math.PI * (station.radius + wall[index]) * spans[index]) : 0;
        field.set([wall[index], contact.envelopes[index], station.radius, pressure], index * 4);
      });
      const { pose, clearance } = contactPose(contact.stations, profile, advance, settings.angle);
      const inside = clamp(advance, 0, profile.length);
      const tipOrgan = inside <= 0 ? 'outside' : anatomy.pelvic ? advance >= contact.stations.at(-1)!.arc * 0.85 ? 'fornix' : 'vagina' :
        (stations.find(station => station.arc >= advance) ?? stations.at(-1)!).organ;
      const frame: ContactFrame = { advance, requested, inside, outside: profile.length - inside, fullyInside: inside === profile.length && clearance >= 0,
        pose, field, force: contact.force, elasticForce: contact.elasticForce, bendingForce: contact.bendingForce, frictionForce: contact.frictionForce,
        dominantOrgan, normalForce: contact.normalForce, elasticEnergy: storedEnergy, bendingEnergy: contact.bending,
        blocked: blocked || requested > end, limit, exceeded, strain: peakStrain, tipOrgan, phase: '', residual: Math.max(0, residual),
        ...(moveAbdomen?.(wall) ?? { abdomen: noAbdomen, bulge: 0 }) };
      return frame;
    },
  };
}

/** Progress observers may read the growing timeline after each frame; its arrays remain owned by the solver. */
export function solveContactTimeline(anatomy: ContactRoute, profile: ContactProfile, settings: ContactSettings, loading: ContactLoading = 'force',
  onProgress?: (completed: number, total: number, partial: ContactTimeline) => void, control?: ContactComputationControl): ContactTimeline {
  const solver = createContactSolver(anatomy, profile, settings, loading, control?.checkpoint), frames: ContactFrame[] = [];
  // For the medically grounded uterus illustration, request up to solver.end + 45 mm so blocked props
  // smoothly demonstrate closed-vault arrest, rising perforation-risk stress, and external shaft buckling!
  const target = anatomy.pelvic?.illustration
    ? Math.min(profile.length + 0.008, solver.end + 0.045)
    : anatomy.pelvic
      ? profile.length + 0.008
      : Math.min(profile.length + 0.008, solver.end + 0.001);
  let maxAdvance = 0, peakFrame = 0;
  let withdrawalFrom = target;
  for (let index = 0; index <= CONTACT_STEPS; index++) {
    control?.beginFrame(index);
    const incoming = -0.018 + (target + 0.018) * smooth((index - 20) / 140);
    const requested = index <= CONTACT_WITHDRAW_START ? incoming : anatomy.pelvic && !anatomy.pelvic.illustration ?
      withdrawalFrom + (-0.018 - withdrawalFrom) * smooth((index - CONTACT_WITHDRAW_START) / 50) :
      incoming + (-0.018 - incoming) * smooth((index - CONTACT_WITHDRAW_START) / 50);
    const frame = solver.step(requested);
    control?.acceptFrame(frame);
    if (index === CONTACT_WITHDRAW_START) withdrawalFrom = frame.advance;
    frame.phase = anatomy.pelvic && frame.blocked ? frame.limit === 'boundary' ? (anatomy.pelvic.illustration ? '抵达封闭穹窿 · 余段体外受阻' : '抵达模型穹窿边界') : frame.limit === 'strain' ? '达到模型形变上限' : frame.limit === 'solver' ? '接触约束尚未收敛，暂停推进' : '接触受阻' :
      index < 20 ? '接近入口' : index >= 240 ? '回弹' : index > CONTACT_WITHDRAW_START ? '退出' :
      frame.blocked ? frame.limit === 'solver' ? '接触约束尚未收敛，暂停推进' : frame.limit === 'boundary' ? '抵达解剖边界' : '接触受阻' : index >= CONTACT_HOLD_START ? '保持' : '推进';
    if (frame.advance > maxAdvance + 1e-9 || (anatomy.pelvic?.illustration && frame.advance >= maxAdvance - 1e-9 && frame.force > (frames[peakFrame]?.force ?? -1))) {
      maxAdvance = Math.max(maxAdvance, frame.advance);
      peakFrame = index;
    }
    if (anatomy.pelvic && !anatomy.pelvic.illustration && frame.blocked && Math.abs(frame.advance - maxAdvance) < 1e-10 && !frames[peakFrame]?.blocked) peakFrame = index;
    const previous = frames.at(-1);
    if (previous) {
      if (frame.pose.every((value, i) => value === previous.pose[i])) frame.pose = previous.pose;
      if (frame.field.every((value, i) => value === previous.field[i])) frame.field = previous.field;
      if (frame.abdomen.every((value, i) => value === previous.abdomen[i])) frame.abdomen = previous.abdomen;
      if (frame.abdomenPoints && previous.abdomenPoints && frame.abdomenPoints.every((value, i) => value === previous.abdomenPoints![i])) frame.abdomenPoints = previous.abdomenPoints;
    }
    frames.push(frame);
    onProgress?.(index + 1, CONTACT_STEPS + 1, { frames, maxAdvance, peakFrame, routeLength: anatomy.length });
  }
  return { frames, maxAdvance, peakFrame, routeLength: anatomy.length };
}
