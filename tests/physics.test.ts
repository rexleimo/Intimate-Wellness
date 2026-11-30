import { describe, expect, it } from "vitest";
import { AnalSimulation } from "../src/physics/anal-simulation";
import { UterineSimulation } from "../src/physics/uterine-simulation";
import { Spring1D } from "../src/physics/spring";

describe("Spring1D", () => {
  it("settles deterministically at the target", () => {
    const spring = new Spring1D(0, 90, 16);
    spring.setTarget(1);
    for (let i = 0; i < 240; i += 1) spring.step(1 / 60);
    expect(spring.position).toBeCloseTo(1, 3);
    expect(spring.velocity).toBeCloseTo(0, 3);
  });

  it("clamps large frame gaps", () => {
    const spring = new Spring1D(0, 90, 16);
    spring.setTarget(1);
    spring.step(10);
    expect(Number.isFinite(spring.position)).toBe(true);
    expect(spring.position).toBeLessThan(1);
  });
});

describe("anal simulation", () => {
  it("larger diameter produces more dilation", () => {
    const small = new AnalSimulation({ depthCm: 8, diameterMm: 14, shape: "rounded" }).settle();
    const large = new AnalSimulation({ depthCm: 8, diameterMm: 60, shape: "rounded" }).settle();
    expect(large.dilation).toBeGreaterThan(small.dilation);
    expect(large.stress).toBeGreaterThan(small.stress);
  });

  it("reset returns to the neutral state", () => {
    const sim = new AnalSimulation({ depthCm: 12, diameterMm: 55, shape: "rigid" });
    sim.reset();
    expect(sim.snapshot()).toEqual({
      insertion: 0,
      dilation: 0,
      lateralOffset: 0,
      rectalShift: 0,
      stress: 0,
    });
  });
});

describe("uterine simulation", () => {
  it("cavity expansion grows after cervical passage", () => {
    const cervix = new UterineSimulation({
      progress: 0.34,
      diameterMm: 16,
      angleDeg: 5,
      tissueContext: "baseline",
    }).settle();
    const cavity = new UterineSimulation({
      progress: 0.9,
      diameterMm: 16,
      angleDeg: 5,
      tissueContext: "baseline",
    }).settle();
    expect(cervix.cervicalDilation).toBeGreaterThanOrEqual(0.5);
    expect(cavity.cavityExpansion).toBeGreaterThan(cervix.cavityExpansion);
  });

  it("reset returns to the neutral state", () => {
    const sim = new UterineSimulation({
      progress: 0.8,
      diameterMm: 30,
      angleDeg: 25,
      tissueContext: "postpartum",
    });
    sim.reset();
    expect(sim.snapshot()).toEqual({
      progress: 0,
      cervicalDilation: 0,
      cavityExpansion: 0,
      wallDisplacement: 0,
      tilt: 0,
      stress: 0,
    });
  });
});
