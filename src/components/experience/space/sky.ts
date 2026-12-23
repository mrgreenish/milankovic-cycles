import { Matrix4, Vector3 } from "three";
import { PRESENT_PARAMETERS } from "@/lib/orbital/insolation";

/**
 * The sky behind the scene, set the way it stands today. The scene's ground
 * plane is the plane of Earth's orbit and its +X axis points at the closest
 * approach, so a star's place follows from its ecliptic coordinates and today's
 * perihelion. Earth's axis then points at Polaris, as it should.
 *
 * The sky does not turn when the orbit changes: over thousands of years the
 * scene shows the shape of the orbit, not the drift of the constellations.
 */
const RAD = Math.PI / 180;
const OBLIQUITY = PRESENT_PARAMETERS.obliquityDeg * RAD;
const PERIHELION = PRESENT_PARAMETERS.earthPerihelionLongitudeDeg * RAD;

/** The scene direction of a place in the sky, from right ascension and declination in degrees (J2000). */
export function skyDirection(raDeg: number, decDeg: number, out = new Vector3()) {
  const ra = raDeg * RAD;
  const dec = decDeg * RAD;
  const x = Math.cos(dec) * Math.cos(ra);
  const equatorialY = Math.cos(dec) * Math.sin(ra);
  const equatorialZ = Math.sin(dec);
  // Equator to ecliptic, then turn so that perihelion lies along +X.
  const y = equatorialY * Math.cos(OBLIQUITY) + equatorialZ * Math.sin(OBLIQUITY);
  const north = -equatorialY * Math.sin(OBLIQUITY) + equatorialZ * Math.cos(OBLIQUITY);
  const cos = Math.cos(PERIHELION);
  const sin = Math.sin(PERIHELION);
  return out.set(x * cos + y * sin, north, -(y * cos - x * sin));
}

/** Turns galactic axes (X to the centre of the Milky Way, Y to its north pole) into scene axes. */
export function galacticFrame() {
  const pole = skyDirection(192.859, 27.128);
  const centre = skyDirection(266.405, -28.936);
  // The published directions are rounded; make the pair exactly square.
  centre.addScaledVector(pole, -centre.dot(pole)).normalize();
  // Z points away from increasing galactic longitude, to keep the frame right-handed.
  const back = new Vector3().crossVectors(centre, pole);
  return new Matrix4().makeBasis(centre, pole, back);
}

/** The direction at a galactic longitude and latitude in radians, on galactic axes. */
export function galacticDirection(l: number, b: number, out = new Vector3()) {
  return out.set(Math.cos(b) * Math.cos(l), Math.sin(b), -Math.cos(b) * Math.sin(l));
}

/**
 * The brightest stars and the ones that draw the best-known constellations:
 * right ascension in hours, declination in degrees (J2000), visual magnitude
 * and B−V colour, rounded.
 */
export const BRIGHT_STARS: readonly (readonly [number, number, number, number])[] = [
  [6.752, -16.72, -1.46, 0.0], // Sirius
  [6.399, -52.7, -0.74, 0.15], // Canopus
  [14.66, -60.83, -0.27, 0.71], // Rigil Kentaurus
  [14.261, 19.18, -0.05, 1.23], // Arcturus
  [18.616, 38.78, 0.03, 0.0], // Vega
  [5.278, 46.0, 0.08, 0.8], // Capella
  [5.242, -8.2, 0.13, -0.03], // Rigel
  [7.655, 5.22, 0.34, 0.42], // Procyon
  [1.629, -57.24, 0.46, -0.16], // Achernar
  [5.919, 7.41, 0.5, 1.85], // Betelgeuse
  [14.064, -60.37, 0.61, -0.23], // Hadar
  [19.846, 8.87, 0.77, 0.22], // Altair
  [12.443, -63.1, 0.77, -0.24], // Acrux
  [4.599, 16.51, 0.85, 1.54], // Aldebaran
  [16.49, -26.43, 0.96, 1.83], // Antares
  [13.42, -11.16, 0.97, -0.23], // Spica
  [7.755, 28.03, 1.14, 1.0], // Pollux
  [22.961, -29.62, 1.16, 0.09], // Fomalhaut
  [20.69, 45.28, 1.25, 0.09], // Deneb
  [12.795, -59.69, 1.25, -0.23], // Mimosa
  [10.14, 11.97, 1.35, -0.11], // Regulus
  [6.977, -28.97, 1.5, -0.21], // Adhara
  [7.577, 31.89, 1.58, 0.03], // Castor
  [12.519, -57.11, 1.63, 1.59], // Gacrux
  [17.56, -37.1, 1.63, -0.22], // Shaula
  [5.419, 6.35, 1.64, -0.22], // Bellatrix
  [5.438, 28.61, 1.65, -0.13], // Elnath
  [9.22, -69.72, 1.67, 0.0], // Miaplacidus
  [5.604, -1.2, 1.69, -0.18], // Alnilam
  [22.137, -46.96, 1.74, -0.13], // Alnair
  [5.679, -1.94, 1.77, -0.2], // Alnitak
  [12.9, 55.96, 1.77, -0.02], // Alioth
  [8.158, -47.34, 1.78, -0.22], // Gamma Velorum
  [11.062, 61.75, 1.79, 1.07], // Dubhe
  [3.405, 49.86, 1.8, 0.48], // Mirfak
  [7.14, -26.39, 1.84, 0.68], // Wezen
  [18.403, -34.38, 1.85, -0.03], // Kaus Australis
  [8.375, -59.51, 1.86, 1.28], // Avior
  [13.792, 49.31, 1.86, -0.19], // Alkaid
  [17.622, -43.0, 1.87, 0.4], // Sargas
  [5.992, 44.95, 1.9, 0.03], // Menkalinan
  [16.811, -69.03, 1.92, 1.44], // Atria
  [6.629, 16.4, 1.93, 0.0], // Alhena
  [20.427, -56.74, 1.94, -0.2], // Peacock
  [8.745, -54.71, 1.96, 0.04], // Delta Velorum
  [2.53, 89.26, 1.98, 0.6], // Polaris
  [6.378, -17.96, 1.98, -0.23], // Mirzam
  [9.46, -8.66, 1.98, 1.44], // Alphard
  [2.12, 23.46, 2.0, 1.15], // Hamal
  [0.726, -17.99, 2.02, 1.02], // Diphda
  [18.921, -26.3, 2.02, -0.22], // Nunki
  [1.162, 35.62, 2.05, 1.58], // Mirach
  [0.14, 29.09, 2.06, -0.11], // Alpheratz
  [14.111, -36.37, 2.06, 1.01], // Menkent
  [17.582, 12.56, 2.07, 0.15], // Rasalhague
  [14.845, 74.16, 2.08, 1.47], // Kochab
  [5.796, -9.67, 2.09, -0.17], // Saiph
  [3.136, 40.96, 2.12, -0.05], // Algol
  [11.818, 14.57, 2.13, 0.09], // Denebola
  [12.692, -48.96, 2.17, -0.01], // Gamma Centauri
  [9.133, -43.43, 2.21, 1.66], // Suhail
  [15.578, 26.71, 2.23, -0.02], // Alphecca
  [13.399, 54.93, 2.23, 0.02], // Mizar
  [20.37, 40.26, 2.23, 0.68], // Sadr
  [17.943, 51.49, 2.23, 1.52], // Eltanin
  [5.533, -0.3, 2.23, -0.22], // Mintaka
  [0.675, 56.54, 2.24, 1.17], // Schedar
  [8.06, -40.0, 2.25, -0.26], // Naos
  [9.285, -59.28, 2.25, 0.18], // Aspidiske
  [0.153, 59.15, 2.27, 0.34], // Caph
  [16.836, -34.29, 2.29, 1.15], // Epsilon Scorpii
  [13.665, -53.47, 2.3, -0.22], // Epsilon Centauri
  [14.699, -47.39, 2.3, -0.2], // Alpha Lupi
  [14.592, -42.16, 2.31, -0.19], // Eta Centauri
  [16.006, -22.62, 2.32, -0.12], // Dschubba
  [11.031, 56.38, 2.37, -0.02], // Merak
  [0.438, -42.31, 2.38, 1.09], // Ankaa
  [21.736, 9.88, 2.39, 1.53], // Enif
  [23.063, 28.08, 2.42, 1.67], // Scheat
  [11.897, 53.69, 2.44, 0.0], // Phecda
  [20.77, 33.97, 2.46, 1.03], // Epsilon Cygni
  [0.945, 60.72, 2.47, -0.15], // Gamma Cassiopeiae
  [23.079, 15.21, 2.48, -0.04], // Markab
  [9.369, -55.01, 2.5, -0.18], // Kappa Velorum
  [13.926, -47.29, 2.55, -0.22], // Zeta Centauri
  [12.139, -50.72, 2.6, -0.12], // Delta Centauri
  [15.283, -9.38, 2.61, -0.11], // Zubeneschamali
  [16.091, -19.81, 2.62, -0.07], // Acrab
  [1.43, 60.24, 2.68, 0.13], // Ruchbah
  [12.62, -69.14, 2.69, -0.2], // Alpha Muscae
  [10.716, -64.39, 2.76, -0.22], // Theta Carinae
  [12.252, -58.75, 2.79, -0.23], // Delta Crucis
  [19.512, 27.96, 3.08, 1.13], // Albireo
  [12.257, 57.03, 3.31, 0.08], // Megrez
  [1.907, 63.67, 3.37, -0.15], // Segin
];

/** Fades from blue-white through white to orange with the B−V colour index. */
export function starColor(bv: number): [number, number, number] {
  const t = Math.min(1, Math.max(0, (bv + 0.3) / 1.9));
  return t < 0.35
    ? [0.62 + t * 1.08, 0.76 + t * 0.6, 1]
    : [1, 0.97 - (t - 0.35) * 0.45, 1 - (t - 0.35) * 0.95];
}

export const FAINT_STARS = 2600;
const FAINTEST = 6.6;
const BRIGHTEST_FAINT = 2.9;

/**
 * Star buffers: position (unit length), and colour with brightness in alpha.
 * The bright stars come first and are real. The faint ones are invented, in
 * realistic numbers: many more dim ones than bright, crowding toward the plane
 * of the Milky Way.
 */
export function buildStars() {
  let seed = 7331;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  const count = BRIGHT_STARS.length + FAINT_STARS;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 4);
  const point = new Vector3();
  const galaxy = galacticFrame();
  const write = (index: number, magnitude: number, bv: number) => {
    positions.set([point.x, point.y, point.z], index * 3);
    // 0 at the limit of the naked eye, 1 for Sirius.
    const brightness = Math.min(1, Math.max(0, (6.8 - magnitude) / 8.26));
    colors.set([...starColor(bv), brightness], index * 4);
  };
  BRIGHT_STARS.forEach(([hours, dec, magnitude, bv], index) => {
    skyDirection(hours * 15, dec, point);
    write(index, magnitude, bv);
  });
  for (let i = 0; i < FAINT_STARS; i++) {
    const l = random() * Math.PI * 2;
    const even = Math.asin(random() * 2 - 1);
    // Three uniform draws make a rounded bump, about 11° wide, around the plane.
    const near = ((random() + random() + random()) / 1.5 - 1) * 0.42;
    galacticDirection(l, random() < 0.5 ? even : near, point).applyMatrix4(galaxy);
    // Each step of one magnitude holds about three times as many stars.
    const magnitude = Math.max(
      BRIGHTEST_FAINT,
      FAINTEST + Math.log10(Math.max(random(), 1e-6)) / 0.5,
    );
    write(BRIGHT_STARS.length + i, magnitude, random() * random() * 2 - 0.25);
  }
  return { positions, colors, count };
}
