import type { RiskAssessment, TissueContext, UterineParams } from "./types";

export const UTERINE_LIMITS = {
  progress: { min: 0, max: 1 },
  diameterMm: { min: 4, max: 40 },
  angleDeg: { min: 0, max: 35 },
} as const;

export const DEFAULT_UTERINE_PARAMS: UterineParams = {
  progress: 0.35,
  diameterMm: 12,
  angleDeg: 8,
  tissueContext: "baseline",
};

const TISSUE_FACTOR: Record<TissueContext, number> = {
  baseline: 1,
  postpartum: 1.35,
  lactating: 1.55,
};

export function clampUterineParams(params: UterineParams): UterineParams {
  return {
    progress: clamp(params.progress, UTERINE_LIMITS.progress.min, UTERINE_LIMITS.progress.max),
    diameterMm: clamp(
      params.diameterMm,
      UTERINE_LIMITS.diameterMm.min,
      UTERINE_LIMITS.diameterMm.max,
    ),
    angleDeg: clamp(params.angleDeg, UTERINE_LIMITS.angleDeg.min, UTERINE_LIMITS.angleDeg.max),
    tissueContext: params.tissueContext,
  };
}

export function assessUterineRisk(rawParams: UterineParams): RiskAssessment {
  const params = clampUterineParams(rawParams);
  const progress = params.progress;
  const diameter = normalize(
    params.diameterMm,
    UTERINE_LIMITS.diameterMm.min,
    UTERINE_LIMITS.diameterMm.max,
  );
  const angle = normalize(
    params.angleDeg,
    UTERINE_LIMITS.angleDeg.min,
    UTERINE_LIMITS.angleDeg.max,
  );
  const tissue = TISSUE_FACTOR[params.tissueContext];

  const cervicalStress = clamp(passageEnvelope(progress) * (0.3 + diameter * 0.55) * tissue, 0, 1);
  const cavityPressure = clamp(Math.max(0, progress - 0.48) * (0.45 + diameter) * tissue, 0, 1);
  const wallStress = clamp((cavityPressure * 0.65 + angle * progress * 0.6) * tissue, 0, 1);
  const infection = clamp(progress * (0.3 + diameter * 0.45), 0, 1);
  const score = clamp(
    cervicalStress * 0.25 + cavityPressure * 0.25 + wallStress * 0.32 + infection * 0.18,
    0,
    1,
  );

  return {
    level: toRiskLevel(score),
    score,
    headline: headlineFor(score),
    summary:
      "子宫不是普通管腔。宫颈通过、宫腔受压、角度与组织状态都会改变风险；不存在通用安全深度。",
    mechanisms: [
      mechanism("uterine-cervix", "宫颈通过损伤机制", cervicalStress, cervicalStress > 0.32),
      mechanism("uterine-cavity", "宫腔受压", cavityPressure, cavityPressure > 0.24),
      mechanism("uterine-wall", "宫壁应力集中", wallStress, wallStress > 0.38),
      mechanism("uterine-perforation", "子宫穿孔风险机制", wallStress, wallStress > 0.7),
      mechanism("uterine-infection", "感染风险机制", infection, infection > 0.28),
    ],
  };
}

function passageEnvelope(progress: number): number {
  if (progress <= 0.22) return progress / 0.22;
  if (progress <= 0.52) return 1;
  return Math.max(0, 1 - (progress - 0.52) / 0.48);
}

function mechanism(id: string, label: string, intensity: number, active: boolean) {
  return { id, label, intensity: clamp(intensity, 0, 1), active };
}

function toRiskLevel(score: number): RiskAssessment["level"] {
  if (score >= 0.7) return "high";
  if (score >= 0.38) return "elevated";
  return "lower";
}

function headlineFor(score: number): string {
  if (score >= 0.7) return "宫壁损伤与穿孔机制显著升高";
  if (score >= 0.38) return "宫颈与宫壁应力升高";
  return "仍存在通过损伤与感染机制";
}

function normalize(value: number, min: number, max: number): number {
  return clamp((value - min) / (max - min), 0, 1);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
