import { RAPIER as R, initializePelvicWasm } from './pelvic-wasm-runtime.ts';
import { createWasmPelvicTissue } from './pelvic-wasm-tissue.ts';
import { createWasmPelvicRod } from './pelvic-wasm-rod.ts';
import { createPelvicSurfaceCheck } from './pelvic-wasm-surface-query.ts';
import { clamp } from './contact-math.ts';
import { pelvicConstraintLimit } from './pelvic-contact-solver.ts';
import type { ContactLoading, ContactProfile, ContactRoute, ContactSettings } from './contact-types.ts';

export type PelvicWasmState = {
  requested: number; advance: number; elapsed: number; pose: Float32Array; surfacePoints: Map<string, Float32Array>;
  finite: boolean; residual: number; gaps: Record<string, number>; rodResidual: number;
  strain: number; strainRatio: number; volume: number;
};

/** A failed native trial must never be published as a converged or physically blocked UI frame. */
export class PelvicWasmValidationError extends Error {
  constructor(readonly state: PelvicWasmState, readonly limit: NonNullable<ReturnType<typeof pelvicConstraintLimit>>) {
    super(`Experimental WASM state rejected (${limit}): penetration ${(state.residual * 1000).toFixed(3)} mm, rod residual ${state.rodResidual}, material ratio ${state.strainRatio}`);
    this.name = 'PelvicWasmValidationError';
  }
}

/** Experimental numerical states only. Forces, pressures and UI frames have no validated native adapter yet. */
export async function createPelvicWasmExperiment(route: ContactRoute, profile: ContactProfile, settings: ContactSettings, loading: ContactLoading) {
  if (route.module !== 'uterus' || !route.pelvic?.sections || !route.parts?.some(part => part.elasticWall) || route.stations.length < 2 ||
    !Number.isFinite(profile.length) || profile.length <= 0 || profile.rings.length < 2 ||
    profile.rings.some((ring, index) => !Number.isFinite(ring.height) || !Number.isFinite(ring.radius) || ring.radius < 0 ||
      ring.height < 0 || ring.height > profile.length || index > 0 && ring.height <= profile.rings[index - 1].height) ||
    profile.rings[0].height !== 0 || profile.rings.at(-1)!.height !== profile.length ||
    Object.values(settings).some(value => !Number.isFinite(value)) || settings.stiffness <= 0 || settings.rodYoung <= 0 ||
    settings.friction < 0 || settings.drive < 0 || !['prescribed', 'force'].includes(loading)) throw new Error('Invalid experimental WASM pelvic model');
  const started = performance.now();
  await initializePelvicWasm();
  const world = new R.World({ x: 0, y: 0, z: 0 });
  try {
    world.integrationParameters.numSolverIterations = 12;
    world.integrationParameters.numInternalPgsIterations = 2;
    world.integrationParameters.contact_natural_frequency = 2000;
    world.integrationParameters.normalizedAllowedLinearError = 0.000005;
    world.integrationParameters.normalizedPredictionDistance = 0.001;
    world.integrationParameters.maxCcdSubsteps = 4;
    world.integrationParameters.softBodiesMaxExtraSubsteps = 4;
    const anatomy = { ...route, parts: route.parts };
    const tissue = createWasmPelvicTissue(world, anatomy, settings), rod = createWasmPelvicRod(world, anatomy, profile, settings, loading);
    const surfaceCheck = createPelvicSurfaceCheck(anatomy, profile);
    const metrics = { backend: 'rapier-wasm', setupMilliseconds: performance.now() - started, nativeSteps: 0,
      completedStates: 0, maximumStepMilliseconds: 0, maximumContactResidual: 0, maximumRodResidual: 0 };
    let command = -0.018, elapsed = 0, disposed = false, failed = false;
    return { metrics,
      step(requested: number, dt = 1 / 48): PelvicWasmState {
        if (disposed || failed) throw new Error(`Experimental WASM world is ${disposed ? 'disposed' : 'rejected'}`);
        if (!Number.isFinite(requested) || !Number.isFinite(dt) || dt <= 0 || dt > 0.1) throw new Error('Invalid experimental WASM step');
        const stepStarted = performance.now(), origin = command;
        const target = origin + clamp(clamp(requested, -0.018, profile.length + 0.008) - origin, -0.18 * dt, 0.18 * dt);
        const steps = Math.ceil(dt * 240);
        world.timestep = dt / steps;
        try {
          for (let index = 1; index <= steps; index++) {
            rod.guide(world, origin + (target - origin) * index / steps); world.step(); metrics.nativeSteps++;
          }
          elapsed += dt; command = rod.depth(world); tissue.sync(world);
          const pose = rod.pose(world), surfaces = tissue.surfaces(world), measured = tissue.measure();
          const checked = surfaceCheck(pose, surfaces), rodResidual = rod.residual(world);
          const state: PelvicWasmState = { requested, advance: command, elapsed, pose, surfacePoints: surfaces,
            ...measured, ...checked, rodResidual,
            finite: measured.finite && [command, rodResidual, measured.strain, measured.strainRatio, measured.volume, checked.residual].every(Number.isFinite) && pose.every(Number.isFinite) &&
              [...surfaces.values()].every(points => points.every(Number.isFinite)) };
          metrics.maximumContactResidual = Math.max(metrics.maximumContactResidual, checked.residual);
          metrics.maximumRodResidual = Math.max(metrics.maximumRodResidual, rodResidual);
          const limit = pelvicConstraintLimit(state);
          if (limit) throw new PelvicWasmValidationError(state, limit);
          metrics.completedStates++;
          return state;
        } catch (cause) { failed = true; throw cause; }
        finally { metrics.maximumStepMilliseconds = Math.max(metrics.maximumStepMilliseconds, performance.now() - stepStarted); }
      },
      dispose() { if (!disposed) { disposed = true; world.free(); } },
    };
  } catch (cause) { world.free(); throw cause; }
}
