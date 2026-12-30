import { describe, expect, it } from "vitest";
import { labPath } from "./labPath";
import { LAB_BOUNDS, parseLabQuery } from "./query";
import { isSetupValue, type SetupKey } from "./setupPatterns";
import { TIME_END_KYR, TIME_START_KYR } from "./timeline";

const range = (min: number, max: number, step: number, decimals: number) =>
  Array.from({ length: Math.round((max - min) / step) + 1 }, (_, index) =>
    (min + index * step).toFixed(decimals),
  );

/** Whether the lab itself accepts the value. */
const labAccepts = (key: SetupKey, value: string) =>
  parseLabQuery(new URLSearchParams({ [key]: value })).invalidFields.length ===
  0;

describe("shared setup values", () => {
  it("agrees with the lab's limits on both sides of every edge", () => {
    const { eccentricity, obliquityDeg, earthPerihelionLongitudeDeg } =
      LAB_BOUNDS;
    const samples: Record<SetupKey, string[]> = {
      t: range(TIME_START_KYR - 20, TIME_END_KYR + 20, 0.1, 1),
      e: [
        ...range(0, eccentricity.max + 0.05, 0.0001, 4),
        ...range(eccentricity.max - 0.001, eccentricity.max + 0.001, 1e-6, 6),
      ],
      o: range(obliquityDeg.min - 3, obliquityDeg.max + 3, 0.001, 4),
      p: [
        ...range(0, earthPerihelionLongitudeDeg.max + 700, 0.5, 3),
        ...range(359, 361, 0.001, 3),
      ],
    };
    for (const key of Object.keys(samples) as SetupKey[]) {
      const disagreeing = samples[key].filter(
        (value) => isSetupValue(key, value) !== labAccepts(key, value),
      );
      expect(disagreeing, key).toEqual([]);
    }
  });

  it("accepts every link the lab writes", () => {
    const links = [
      labPath(parseLabQuery(new URLSearchParams("t=-21.3")).parameters, "5x"),
      labPath(
        {
          eccentricity: LAB_BOUNDS.eccentricity.max,
          obliquityDeg: LAB_BOUNDS.obliquityDeg.max,
          earthPerihelionLongitudeDeg:
            LAB_BOUNDS.earthPerihelionLongitudeDeg.max,
        },
        "actual",
      ),
      labPath(
        {
          eccentricity: LAB_BOUNDS.eccentricity.min,
          obliquityDeg: LAB_BOUNDS.obliquityDeg.min,
          earthPerihelionLongitudeDeg:
            LAB_BOUNDS.earthPerihelionLongitudeDeg.min,
        },
        "5x",
      ),
    ];
    for (const link of links) {
      const query = new URL(link, "https://example.org").searchParams;
      for (const key of ["e", "o", "p"] as const)
        expect(isSetupValue(key, query.get(key)!), `${key} in ${link}`).toBe(
          true,
        );
    }
  });

  it("rejects other spellings, so one setup cannot have endless addresses", () => {
    const rejected: [SetupKey, string[]][] = [
      ["t", ["", "abc", "-021", "-21.00", "-2e1", "+21", " -21", "-21/x"]],
      ["e", ["", "00.05", ".05", "0.0500000", "5e-2", "Infinity"]],
      ["o", ["", "024.5", "24.50000", "24.", "0x18"]],
      ["p", ["", "0270", "270.0000", "-1", "270\n"]],
    ];
    for (const [key, values] of rejected)
      for (const value of values)
        expect(isSetupValue(key, value), `${key}=${value}`).toBe(false);
  });
});
