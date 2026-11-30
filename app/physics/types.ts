import type { AnalParams, UterineParams } from "../risk/types";

export type LabModule = "anal" | "uterine";
export type LabView = "oblique" | "sagittal" | "posterior" | "top";

export interface PhysicsLabState {
  active: boolean;
  module: LabModule;
  view: LabView;
  anal: AnalParams;
  uterine: UterineParams;
  speed: number;
  playing: boolean;
  reset: number;
}

export interface PhysicsFrame {
  progress: number;
  phase: "enter" | "hold" | "exit" | "idle";
  stress: number;
  contacts: number;
}
