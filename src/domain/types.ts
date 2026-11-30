export type ModuleId = "anal" | "uterine";

export type RiskLevel = "lower" | "elevated" | "high";

export type ObjectShape = "rounded" | "ridged" | "rigid";

export type TissueContext = "baseline" | "postpartum" | "lactating";

export interface AnalParams {
  depthCm: number;
  diameterMm: number;
  shape: ObjectShape;
}

export interface UterineParams {
  progress: number;
  diameterMm: number;
  angleDeg: number;
  tissueContext: TissueContext;
}

export interface MechanismState {
  id: string;
  label: string;
  active: boolean;
  intensity: number;
}

export interface RiskAssessment {
  level: RiskLevel;
  score: number;
  headline: string;
  summary: string;
  mechanisms: MechanismState[];
}

export interface AnalRenderState {
  insertion: number;
  dilation: number;
  lateralOffset: number;
  rectalShift: number;
  stress: number;
}

export interface UterineRenderState {
  progress: number;
  cervicalDilation: number;
  cavityExpansion: number;
  wallDisplacement: number;
  tilt: number;
  stress: number;
}
