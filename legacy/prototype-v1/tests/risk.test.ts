import { describe, expect, it } from "vitest";
import { assessAnalRisk, clampAnalParams, DEFAULT_ANAL_PARAMS } from "../src/domain/anal";
import {
  assessUterineRisk,
  clampUterineParams,
  DEFAULT_UTERINE_PARAMS,
} from "../src/domain/uterine";

describe("anal risk", () => {
  it("clamps out-of-range parameters", () => {
    expect(clampAnalParams({ ...DEFAULT_ANAL_PARAMS, depthCm: 99, diameterMm: -10 })).toEqual({
      ...DEFAULT_ANAL_PARAMS,
      depthCm: 16,
      diameterMm: 10,
    });
  });

  it("increases relative score with depth and diameter", () => {
    const low = assessAnalRisk({ depthCm: 2, diameterMm: 12, shape: "rounded" });
    const high = assessAnalRisk({ depthCm: 14, diameterMm: 65, shape: "rigid" });
    expect(high.score).toBeGreaterThan(low.score);
    expect(high.level).toBe("high");
    expect(low.level).not.toBe("high");
  });

  it("never labels a scenario safe", () => {
    const low = assessAnalRisk({ depthCm: 0, diameterMm: 10, shape: "rounded" });
    expect(low.headline).toContain("仍存在");
    expect(low.mechanisms.some((item) => item.active)).toBe(true);
  });
});

describe("uterine risk", () => {
  it("clamps out-of-range parameters", () => {
    expect(clampUterineParams({ ...DEFAULT_UTERINE_PARAMS, progress: 2, angleDeg: -5 })).toEqual({
      ...DEFAULT_UTERINE_PARAMS,
      progress: 1,
      angleDeg: 0,
    });
  });

  it("tissue context changes relative risk", () => {
    const baseline = assessUterineRisk({ ...DEFAULT_UTERINE_PARAMS, tissueContext: "baseline" });
    const lactating = assessUterineRisk({ ...DEFAULT_UTERINE_PARAMS, tissueContext: "lactating" });
    expect(lactating.score).toBeGreaterThan(baseline.score);
  });

  it("never offers a safe depth", () => {
    const low = assessUterineRisk({
      progress: 0,
      diameterMm: 4,
      angleDeg: 0,
      tissueContext: "baseline",
    });
    expect(low.summary).toContain("不存在通用安全深度");
  });
});
