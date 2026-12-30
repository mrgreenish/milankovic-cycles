import { PRESENT_PARAMETERS } from "./insolation";
import type { OrbitScale, OrbitalParameters } from "./types";

// Apart from query.ts, which reads these links back and needs the whole orbital
// record for that: the header and footer of every page make them.

export function serializeLabQuery(
  parameters: OrbitalParameters,
  scale: OrbitScale,
) {
  const query = new URLSearchParams({
    e: parameters.eccentricity.toFixed(6),
    o: parameters.obliquityDeg.toFixed(4),
    p: parameters.earthPerihelionLongitudeDeg.toFixed(3),
    scale,
  });
  return query.toString();
}

export function labPath(
  parameters: OrbitalParameters,
  scale: OrbitScale,
  timeKyr: number | null = null,
) {
  if (timeKyr !== null && timeKyr !== 0)
    return `/lab?${new URLSearchParams({ t: String(Math.round(timeKyr * 10) / 10), scale })}`;
  const query = serializeLabQuery(parameters, scale);
  return query === serializeLabQuery(PRESENT_PARAMETERS, "5x")
    ? "/lab"
    : `/lab?${query}`;
}
