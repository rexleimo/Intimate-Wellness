import type { AnalParams, RiskAssessment } from "./types";

export const ANAL_LIMITS = {
  depthCm: { min: 0, max: 16 },
  diameterMm: { min: 10, max: 70 },
} as const;

export const DEFAULT_ANAL_PARAMS: AnalParams = {
  depthCm: 6,
  diameterMm: 28,
  shape: "rounded",
};

const SHAPE_FACTOR: Record<AnalParams["shape"], number> = {
  rounded: 0.85,
  ridged: 1.05,
  rigid: 1.25,
};

export function clampAnalParams(params: AnalParams): AnalParams {
  return {
    depthCm: clamp(params.depthCm, ANAL_LIMITS.depthCm.min, ANAL_LIMITS.depthCm.max),
    diameterMm: clamp(params.diameterMm, ANAL_LIMITS.diameterMm.min, ANAL_LIMITS.diameterMm.max),
    shape: params.shape,
  };
}

export function assessAnalRisk(rawParams: AnalParams): RiskAssessment {
  const params = clampAnalParams(rawParams);
  const depth = normalize(params.depthCm, ANAL_LIMITS.depthCm.min, ANAL_LIMITS.depthCm.max);
  const diameter = normalize(
    params.diameterMm,
    ANAL_LIMITS.diameterMm.min,
    ANAL_LIMITS.diameterMm.max,
  );
  const shape = SHAPE_FACTOR[params.shape];

  const pressure = clamp((0.22 + diameter * 0.55 + depth * 0.23) * shape, 0, 1);
  const pathStress = clamp(depth * (0.5 + diameter * 0.35) * shape, 0, 1);
  const retention = clamp((depth - 0.58) * 1.8 + (diameter - 0.48) * 0.9, 0, 1);
  const score = clamp(pressure * 0.42 + pathStress * 0.4 + retention * 0.18, 0, 1);

  return {
    level: toRiskLevel(score),
    score,
    headline: headlineFor(score),
    summary:
      "参数变化会改变组织受压、路径偏移和取出难度。个体解剖与组织状态不同，图示不是安全阈值。",
    mechanisms: [
      mechanism("anal-pressure", "组织受压与扩张", pressure, pressure > 0.15),
      mechanism("anal-tear", "黏膜撕裂风险机制", pressure, pressure > 0.66),
      mechanism("anal-path", "直肠路径偏移", pathStress, pathStress > 0.42),
      mechanism("anal-perforation", "肠穿孔风险机制", pathStress, pathStress > 0.78),
      mechanism("anal-retention", "异物嵌顿 / 取出困难", retention, retention > 0.35),
    ],
  };
}

function mechanism(id: string, label: string, intensity: number, active: boolean) {
  return { id, label, intensity: clamp(intensity, 0, 1), active };
}

function toRiskLevel(score: number): RiskAssessment["level"] {
  if (score >= 0.72) return "high";
  if (score >= 0.4) return "elevated";
  return "lower";
}

function headlineFor(score: number): string {
  if (score >= 0.72) return "高风险机制明显增加";
  if (score >= 0.4) return "组织应力与损伤机制升高";
  return "仍存在受压与损伤机制";
}

function normalize(value: number, min: number, max: number): number {
  return clamp((value - min) / (max - min), 0, 1);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
