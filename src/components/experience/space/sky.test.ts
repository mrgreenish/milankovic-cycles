import { describe, expect, it } from "vitest";
import { Vector3 } from "three";
import { PRESENT_PARAMETERS } from "@/lib/orbital/insolation";
import { axisDirection } from "./SceneState";
import {
  BRIGHT_STARS,
  FAINT_STARS,
  buildStars,
  galacticDirection,
  galacticFrame,
  skyDirection,
} from "./sky";

const degrees = (a: Vector3, b: Vector3) => (a.angleTo(b) * 180) / Math.PI;
const radians = (value: number) => (value * Math.PI) / 180;
const star = (hours: number, dec: number) => skyDirection(hours * 15, dec);

describe("the sky behind the scene", () => {
  it("has today's axis pointing at Polaris", () => {
    const axis = axisDirection(
      radians(PRESENT_PARAMETERS.obliquityDeg),
      radians(PRESENT_PARAMETERS.earthPerihelionLongitudeDeg),
      new Vector3(),
    );
    expect(degrees(axis, skyDirection(0, 90))).toBeLessThan(0.01);
    expect(degrees(axis, star(2.53, 89.26))).toBeLessThan(1);
  });

  it("puts the June Sun in front of the June constellations", () => {
    // Seen from Earth at midsummer, the Sun stands at 6 h, +23.4°.
    const parked = (3 * Math.PI) / 2 - radians(PRESENT_PARAMETERS.earthPerihelionLongitudeDeg);
    const sunFromEarth = new Vector3(-Math.cos(parked), 0, Math.sin(parked));
    expect(degrees(sunFromEarth, star(6, PRESENT_PARAMETERS.obliquityDeg))).toBeLessThan(0.01);
  });

  it("keeps the real distances between stars", () => {
    // The pointers of the Plough lie 5.4° apart, the ends of Orion's belt 2.7°.
    expect(degrees(star(11.062, 61.75), star(11.031, 56.38))).toBeCloseTo(5.4, 1);
    expect(degrees(star(5.679, -1.94), star(5.533, -0.3))).toBeCloseTo(2.7, 1);
  });

  it("turns galactic coordinates the right way round", () => {
    const galaxy = galacticFrame();
    expect(galaxy.determinant()).toBeCloseTo(1, 5);
    const at = (l: number, b: number) =>
      galacticDirection(radians(l), radians(b)).applyMatrix4(galaxy);
    // Deneb sits at l 84.3°, b +2.0°; Acrux at l 300.1°, b −0.4°.
    expect(degrees(at(84.3, 2), star(20.69, 45.28))).toBeLessThan(0.3);
    expect(degrees(at(300.1, -0.4), star(12.443, -63.1))).toBeLessThan(0.3);
  });

  it("builds unit directions with more dim stars than bright ones", () => {
    const { positions, colors, count } = buildStars();
    expect(count).toBe(BRIGHT_STARS.length + FAINT_STARS);
    let dim = 0;
    for (let i = 0; i < count; i++) {
      expect(Math.hypot(...positions.subarray(i * 3, i * 3 + 3))).toBeCloseTo(1, 4);
      expect(colors[i * 4 + 3]).toBeGreaterThanOrEqual(0);
      expect(colors[i * 4 + 3]).toBeLessThanOrEqual(1);
      if (colors[i * 4 + 3] < 0.25) dim++;
    }
    expect(dim / count).toBeGreaterThan(0.6);
  });
});
