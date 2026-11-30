import { Spring1D } from '../src/physics/spring.ts';
import type { OrganModule } from './organ-study-catalog.ts';

export type OrganParameters = { rate: number; amplitude: number; diameter: number; angle: number };
export type OrganMotion = { phase: number; stage: string; load: number; cervix: number; cavity: number; breath: number; contraction: number };
export const defaultOrganParameters = (module: OrganModule): OrganParameters => ({
  rate: module === 'heart' ? 72 : module === 'abdomen' ? 12 : 8, amplitude: 0.6, diameter: 12, angle: 8,
});
const clamp = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => { const t = clamp(value); return t * t * (3 - 2 * t); };

/** One normalized educational cycle. Rates are visual controls, not measurements. */
export function organMotion(module: OrganModule, phase: number, parameters: OrganParameters): OrganMotion {
  const p = ((phase % 1) + 1) % 1;
  const load = p < 0.4 ? smooth(p / 0.4) : p < 0.6 ? 1 : 1 - smooth((p - 0.6) / 0.4);
  const breath = (1 - Math.cos(2 * Math.PI * p)) / 2;
  const contraction = p < 0.2 || p >= 0.65 ? 0 : Math.sin(Math.PI * (p - 0.2) / 0.45) ** 2;
  const intensity = clamp(parameters.amplitude);
  const phaseName = module === 'uterus' ? p === 0 ? '静息' : p < 0.4 ? '逐渐加载' : p < 0.6 ? '受压停留' : '释放回弹' :
    module === 'abdomen' ? p === 0 ? '呼气末' : p === 0.5 ? '吸气末' : p < 0.5 ? '吸气' : '呼气' :
    p < 0.1 ? '舒张充盈' : p < 0.2 ? '心房收缩' : p < 0.65 ? '心室收缩' : '心室舒张';
  return { phase: p, stage: phaseName, load: module === 'uterus' ? load * intensity : 0,
    cervix: module === 'uterus' ? load * intensity * (0.25 + clamp(parameters.diameter / 30) * 0.75) : 0,
    cavity: module === 'uterus' ? load * intensity * (0.25 + clamp(parameters.angle / 35) * 0.25) : 0,
    breath: module === 'abdomen' ? breath * intensity : 0, contraction: module === 'heart' ? contraction * intensity : 0 };
}

/** Reuse the prototype's spring-damper tissue response without introducing a new physics engine. */
export function createOrganMotion(module: OrganModule) {
  const cervix = new Spring1D(0, 105, 18), cavity = new Spring1D(0, 85, 17);
  return (phase: number, parameters: OrganParameters, dt?: number): OrganMotion => {
    const motion = organMotion(module, phase, parameters);
    for (const [spring, target] of [[cervix, motion.cervix], [cavity, motion.cavity]] as const) {
      if (dt === undefined) spring.reset(target); else spring.setTarget(target);
    }
    if (dt !== undefined) { motion.cervix = cervix.step(dt); motion.cavity = cavity.step(dt); }
    return motion;
  };
}

export function advanceOrganPhase(phase: number, seconds: number, rate: number) {
  return (phase + Math.max(0, seconds) * Math.max(0, rate) / 60) % 1;
}
