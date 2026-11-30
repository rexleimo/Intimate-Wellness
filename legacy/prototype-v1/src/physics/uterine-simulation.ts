import { assessUterineRisk, clampUterineParams, UTERINE_LIMITS } from "../domain/uterine";
import type { UterineParams, UterineRenderState } from "../domain/types";
import { Spring1D } from "./spring";

export class UterineSimulation {
  private readonly progress = new Spring1D(0, 75, 16);
  private readonly cervical = new Spring1D(0, 105, 18);
  private readonly cavity = new Spring1D(0, 85, 17);
  private readonly wall = new Spring1D(0, 95, 18);
  private readonly tilt = new Spring1D(0, 80, 17);
  private stressValue = 0;

  constructor(
    params: UterineParams = { progress: 0, diameterMm: 4, angleDeg: 0, tissueContext: "baseline" },
  ) {
    this.setParams(params);
  }

  setParams(params: UterineParams): void {
    const p = clampUterineParams(params);
    const diameter = normalize(
      p.diameterMm,
      UTERINE_LIMITS.diameterMm.min,
      UTERINE_LIMITS.diameterMm.max,
    );
    const angle = normalize(p.angleDeg, UTERINE_LIMITS.angleDeg.min, UTERINE_LIMITS.angleDeg.max);
    const passage = Math.max(0, 1 - Math.abs(p.progress - 0.34) / 0.34);
    const cavityTarget = (Math.max(0, p.progress - 0.46) / 0.54) * (0.25 + diameter * 0.75);

    this.progress.setTarget(p.progress);
    this.cervical.setTarget(passage * (0.25 + diameter * 0.75));
    this.cavity.setTarget(cavityTarget);
    this.wall.setTarget(angle * p.progress * 0.22 + cavityTarget * 0.16);
    this.tilt.setTarget(angle * p.progress);
    this.stressValue = assessUterineRisk(p).score;
  }

  step(dt: number): UterineRenderState {
    return {
      progress: this.progress.step(dt),
      cervicalDilation: this.cervical.step(dt),
      cavityExpansion: this.cavity.step(dt),
      wallDisplacement: this.wall.step(dt),
      tilt: this.tilt.step(dt),
      stress: this.stressValue,
    };
  }

  reset(): void {
    this.progress.reset(0);
    this.cervical.reset(0);
    this.cavity.reset(0);
    this.wall.reset(0);
    this.tilt.reset(0);
    this.stressValue = 0;
  }

  settle(): UterineRenderState {
    for (let i = 0; i < 240; i += 1) this.step(1 / 60);
    return this.snapshot();
  }

  snapshot(): UterineRenderState {
    return {
      progress: this.progress.position,
      cervicalDilation: this.cervical.position,
      cavityExpansion: this.cavity.position,
      wallDisplacement: this.wall.position,
      tilt: this.tilt.position,
      stress: this.stressValue,
    };
  }
}

function normalize(value: number, min: number, max: number): number {
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}
