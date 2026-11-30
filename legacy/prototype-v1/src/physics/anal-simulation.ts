import { assessAnalRisk, clampAnalParams, ANAL_LIMITS } from "../domain/anal";
import type { AnalParams, AnalRenderState } from "../domain/types";
import { Spring1D } from "./spring";

export class AnalSimulation {
  private readonly insertion = new Spring1D(0, 70, 15);
  private readonly dilation = new Spring1D(0, 110, 18);
  private readonly lateral = new Spring1D(0, 85, 17);
  private readonly shift = new Spring1D(0, 65, 16);
  private stressValue = 0;

  constructor(params: AnalParams = { depthCm: 0, diameterMm: 10, shape: "rounded" }) {
    this.setParams(params);
  }

  setParams(params: AnalParams): void {
    const p = clampAnalParams(params);
    const depth = normalize(p.depthCm, ANAL_LIMITS.depthCm.min, ANAL_LIMITS.depthCm.max);
    const diameter = normalize(
      p.diameterMm,
      ANAL_LIMITS.diameterMm.min,
      ANAL_LIMITS.diameterMm.max,
    );
    const shapeFactor = p.shape === "rigid" ? 1.18 : p.shape === "ridged" ? 1.04 : 0.92;

    this.insertion.setTarget(depth);
    this.dilation.setTarget(clamp(diameter * (0.32 + depth * 0.68) * shapeFactor, 0, 1));
    this.lateral.setTarget(depth * depth * (0.06 + diameter * 0.16) * shapeFactor);
    this.shift.setTarget(depth * (0.04 + diameter * 0.14));
    this.stressValue = assessAnalRisk(p).score;
  }

  step(dt: number): AnalRenderState {
    return {
      insertion: this.insertion.step(dt),
      dilation: this.dilation.step(dt),
      lateralOffset: this.lateral.step(dt),
      rectalShift: this.shift.step(dt),
      stress: this.stressValue,
    };
  }

  reset(): void {
    this.insertion.reset(0);
    this.dilation.reset(0);
    this.lateral.reset(0);
    this.shift.reset(0);
    this.stressValue = 0;
  }

  settle(): AnalRenderState {
    for (let i = 0; i < 240; i += 1) this.step(1 / 60);
    return this.snapshot();
  }

  snapshot(): AnalRenderState {
    return {
      insertion: this.insertion.position,
      dilation: this.dilation.position,
      lateralOffset: this.lateral.position,
      rectalShift: this.shift.position,
      stress: this.stressValue,
    };
  }
}

function normalize(value: number, min: number, max: number): number {
  return Math.min(1, Math.max(0, (value - min) / (max - min)));
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
