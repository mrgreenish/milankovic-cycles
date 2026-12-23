import { SOLAR_CONSTANT_WM2 } from "@/lib/orbital/insolation";
import { SHORE_SOFTNESS } from "@/lib/orbital/seaLevel";
import { SUNLIGHT_RAMP_GLSL } from "@/lib/orbital/sunlightMap";

// Small, bounded shader programs. All light vectors and normals use world space.
export const sphereVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vTangent;
  varying vec3 vLocal;
  void main() {
    vUv = uv;
    vLocal = normal;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec3 tangent = normalize(vec3(normal.z, 0.0, -normal.x) + vec3(0.00001, 0.0, 0.0));
    vTangent = normalize(mat3(modelMatrix) * tangent);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * Sunlight and air, shared by the globe, its clouds and the glow at its edge.
 * Air scatters blue far more than red, so one set of numbers gives the blue
 * haze over the day side, the pale rim and the red band where the Sun sets.
 * The optical depths are those of clear air; the layer is drawn thicker than
 * the real one so it can be seen.
 */
const air = /* glsl */ `
  const vec3 AIR = vec3(0.046, 0.108, 0.265);
  // Sunlight that reaches a place, by the sine of the Sun's height there.
  vec3 sunlightThroughAir(float height) {
    float h = max(height, 0.0);
    float path = min(1.0 / (h + 0.025 * exp(-11.0 * h)), 34.0);
    return exp(-AIR * 0.35 * path) * vec3(1.015, 1.04, 1.1) * smoothstep(-0.13, 0.07, height);
  }
  // Air between the eye and the ground: 1 looking straight down, 14 at the rim.
  float airPath(float facing) {
    return 1.0 / (max(facing, 0.0) + 0.07);
  }
  // The colour air gives off. Near sunset hardly any blue light is left to
  // scatter, so the haze takes the colour of the light and not a muddy green.
  vec3 airGlow(vec3 scattered, vec3 light) {
    float redness = sqrt(clamp(1.0 - light.b / max(light.r, 0.001), 0.0, 1.0));
    return light * mix(scattered, vec3(dot(scattered, vec3(0.3, 0.4, 0.3))) * vec3(1.05, 0.86, 0.8), redness);
  }
  float airPhase(float cosine) {
    return 0.75 * (1.0 + cosine * cosine);
  }
  // Breaks up the steps of an 8-bit screen in long, dark gradients.
  float dither(vec2 pixel) {
    return (fract(52.9829189 * fract(dot(pixel, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
  }
`;

const common = /* glsl */ `
  uniform float uTime;
  uniform float uDetail;
  uniform sampler2D uNoise;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying vec3 vTangent;
  varying vec3 vLocal;
  vec2 cloudUv(vec2 uv) {
    float latitudeFade = sin(uv.y * 3.14159265);
    vec2 drift = vec2(uTime * 0.00055, 0.0);
    if (uDetail < 0.5) return uv + drift;
    vec2 flow = texture2D(uNoise, uv * vec2(3.0, 2.0) + vec2(uTime * 0.001, 0.0)).rg - 0.5;
    return uv + drift + flow * 0.005 * latitudeFade * min(uDetail, 1.0);
  }
`;

export const earthFragment = /* glsl */ `
  ${common}
  ${air}
  uniform sampler2D uDay;
  uniform sampler2D uSurface;
  uniform sampler2D uNight;
  uniform sampler2D uClouds;
  uniform float uIce;
  uniform float uSea;
  uniform float uLights;
  uniform float uRing;
  uniform float uArctic;
  uniform float uTiltDeg;
  uniform float uSunMap;
  uniform float uSunDecl;
  uniform float uSunDist;
  uniform float uClear;
  ${SUNLIGHT_RAMP_GLSL}
  // Daily mean sunlight at the top of the atmosphere for a latitude, in W/m².
  // Mirrors dailySunlightWm2 in lib/orbital/sunlightMap.ts, which is tested
  // against the site's own calculation.
  float dailySunlight(float sinLat) {
    float cosLat = sqrt(max(0.0, 1.0 - sinLat * sinLat));
    float cosDecl = sqrt(max(0.0, 1.0 - uSunDecl * uSunDecl));
    float cosSunset = clamp(-sinLat * uSunDecl / max(cosLat * cosDecl, 0.00001), -1.0, 1.0);
    float sunset = acos(cosSunset);
    float sinSunset = sqrt(max(0.0, 1.0 - cosSunset * cosSunset));
    return ${SOLAR_CONSTANT_WM2}.0 / (3.14159265 * uSunDist * uSunDist) *
      max(0.0, sunset * sinLat * uSunDecl + cosLat * cosDecl * sinSunset);
  }

  // Southern edge of the ice sheets at full glaciation, by longitude.
  // An illustration shaped after the last glacial maximum, not a reconstruction.
  float iceLimit(float lon) {
    // Squares, not pow(): pow() is undefined for a negative base.
    float na = (lon + 96.0) / 38.0;
    float eu = (lon - 22.0) / 32.0;
    float si = (lon - 78.0) / 20.0;
    float america = exp(-na * na);
    float europe = exp(-eu * eu);
    float siberia = exp(-si * si);
    float limit = 80.0;
    limit = min(limit, mix(80.0, 39.0, america));
    limit = min(limit, mix(80.0, 51.0, europe));
    limit = min(limit, mix(80.0, 72.0, siberia));
    return limit;
  }

  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  // Thunderstorms: now and then a cell of thick night cloud lights up from inside.
  float lightning(vec2 uv) {
    vec2 grid = uv * vec2(46.0, 23.0);
    vec2 cell = floor(grid);
    float seed = hash(cell);
    float beat = uTime * 0.55 + seed * 41.0;
    float strike = step(0.955, hash(cell + floor(beat) * 0.37));
    float age = fract(beat);
    float flicker = exp(-age * 16.0) * (0.55 + 0.45 * sin(age * 90.0 + seed * 6.0));
    vec2 offset = fract(grid) - 0.5 - (vec2(hash(cell + 7.1), hash(cell + 3.7)) - 0.5) * 0.4;
    return strike * max(flicker, 0.0) * exp(-dot(offset, offset) * 26.0);
  }

  // How brightly rough water mirrors the Sun: the GGX lobe for one roughness.
  float glintLobe(float facing, float roughness) {
    float a = roughness * roughness;
    float d = facing * facing * (a - 1.0) + 1.0;
    return a / (3.14159265 * d * d);
  }

  void main() {
    vec3 normal = normalize(vNormal);
    vec3 sun = normalize(-vWorld);
    vec3 view = normalize(cameraPosition - vWorld);
    float sunHeight = dot(normal, sun);
    float facing = max(dot(normal, view), 0.0);
    vec3 tangent = normalize(vTangent);
    vec3 bitangent = normalize(cross(normal, tangent));
    vec4 surface = texture2D(uSurface, vUv);
    float ocean = surface.b;
    float lat = degrees(asin(clamp(vLocal.y, -1.0, 1.0)));
    float lon = vUv.x * 360.0 - 180.0;
    // Sea level. Alpha holds how shallow today's sea is: 0 on land and in deep
    // water, 1 at no depth (see lib/orbital/seaLevel.ts). Where the sea is
    // shallower than the fall, the shelf lies dry.
    float exposed = 0.0;
    float grain = 0.5;
    if (uSea > 0.002) {
      float shallow = (1.0 - surface.a) * 2.0;
      exposed = smoothstep(1.0 - uSea, 1.0 - uSea + ${SHORE_SOFTNESS}, shallow);
      ocean *= 1.0 - exposed;
      grain = texture2D(uNoise, vUv * vec2(30.0, 15.0)).g;
    }
    float iceMask = 0.0;
    // Height of the land ice above its edge, 0 to 1, and its slope to the east and north.
    float iceRise = 1.0;
    vec2 iceSlope = vec2(0.0);
    if (uIce > 0.002) {
      float jitter = (texture2D(uNoise, vUv * vec2(9.0, 4.5)).r - 0.5) * 7.0 +
        (texture2D(uNoise, vUv * vec2(26.0, 13.0)).g - 0.5) * 2.4;
      float limit = 90.0 - (90.0 - iceLimit(lon)) * uIce + jitter * uIce;
      float edge = smoothstep(limit - 0.7, limit + 0.7, lat);
      float land = 1.0 - ocean;
      iceMask = edge * (land * 0.96 + (1.0 - land) * smoothstep(62.0, 76.0, lat) * 0.8);
      ocean *= 1.0 - iceMask;
      if (uDetail > 0.5) {
        // An ice sheet is a dome: steep at the margin, flat on top. The slope
        // runs across the edge, which follows the outline as well as the latitude.
        float inland = clamp((lat - limit) / 7.0, 0.0, 1.0);
        iceRise = inland * inland * (3.0 - 2.0 * inland);
        float steep = 6.0 * inland * (1.0 - inland) / 7.0 * edge * land;
        float outline = (iceLimit(lon + 1.0) - iceLimit(lon - 1.0)) * 0.5 * uIce;
        iceSlope = steep * vec2(outline / max(0.2, cos(radians(lat))), 1.0);
      }
    }
    vec2 perturbation = (surface.rg * 2.0 - 1.0) * min(uDetail, 1.0);
    vec3 terrainNormal = normalize(normal * sqrt(max(0.1, 1.0 - dot(perturbation, perturbation))) + tangent * perturbation.x + bitangent * perturbation.y);
    float daylight = smoothstep(-0.08, 0.16, sunHeight);
    float diffuse = max(dot(terrainNormal, sun), 0.0);
    if (uIce > 0.002 && uDetail > 0.5) {
      // Light the ice by its own slope, so the sunward margin shines and the far one falls into shade.
      vec3 iceNormal = normalize(normal - 2.4 * (tangent * iceSlope.x + bitangent * iceSlope.y));
      diffuse = mix(diffuse, max(dot(iceNormal, sun), 0.0), iceMask);
    }
    vec3 albedo = texture2D(uDay, vUv).rgb;
    // Dry shelf: the day map shows shallow water there, so paint it as land.
    // Steppe and tundra in the north, greener toward the tropics. An illustration.
    if (uSea > 0.002) {
      vec3 shelf = mix(vec3(0.075, 0.115, 0.05), vec3(0.17, 0.165, 0.11), smoothstep(18.0, 48.0, abs(lat)));
      albedo = mix(albedo, shelf * (0.62 + 0.76 * grain), exposed);
    }
    // A warmer world (ice below zero): the Arctic pack pulls back toward the pole
    // and Greenland loses its southern ice first. Only snow-white pixels change,
    // and only far north, so mountain snow elsewhere stays.
    float melt = clamp(-uIce / 0.12, 0.0, 1.0);
    if (melt > 0.002) {
      float whiteness = min(albedo.r, min(albedo.g, albedo.b));
      float chroma = max(albedo.r, max(albedo.g, albedo.b)) - whiteness;
      float snow = smoothstep(0.5, 0.78, whiteness) * (1.0 - smoothstep(0.08, 0.22, chroma));
      float edge = mix(58.0 + 26.0 * melt, 62.0 + 26.0 * melt, ocean);
      float gone = snow * smoothstep(54.0, 58.0, lat) * (1.0 - smoothstep(edge - 1.0, edge + 1.0, lat));
      albedo = mix(albedo, mix(vec3(0.19, 0.17, 0.13), vec3(0.02, 0.06, 0.12), ocean), gone);
    }
    // Preserve actual coastlines while giving deep ocean its blue optical depth.
    albedo = mix(albedo, mix(vec3(0.006, 0.022, 0.052), albedo, 0.45), ocean * 0.65);
    // With no added ice the mix is zero. Keep this branch uniform across the
    // globe so texture derivatives (and the ice edge) stay unchanged.
    if (uIce > 0.002) {
      // Bluer at the steep margin, white on the plateau.
      vec3 ice = mix(vec3(0.7, 0.84, 1.0), vec3(0.86, 0.93, 1.0), iceRise);
      albedo = mix(albedo, ice * (0.94 + 0.06 * texture2D(uNoise, vUv * vec2(40.0, 20.0)).b), iceMask * 0.95);
    }
    // Clouds. They float above the ground, so where the line of sight and the
    // sunlight cross them shifts with the angle: the first gives them depth, the
    // second lays their shadows beside them.
    float cosLat = max(sqrt(max(0.0, 1.0 - vLocal.y * vLocal.y)), 0.12);
    vec2 perRadian = vec2(0.15915494 / cosLat, 0.31830989);
    vec2 towardEye = vec2(dot(view, tangent), dot(view, bitangent)) * perRadian / max(facing, 0.25);
    vec2 towardSun = vec2(dot(sun, tangent), dot(sun, bitangent)) * perRadian / max(sunHeight, 0.22);
    vec2 cloudAt = cloudUv(vUv + towardEye * 0.006);
    float density = texture2D(uClouds, cloudAt).r;
    float relief = 0.0;
    float shadow = 0.0;
    vec3 ripple = vec3(0.0);
    if (uDetail > 0.5) {
      // Finer wisps than the cloud map holds, only where cloud is thinning out,
      // and not near the poles, where the map's columns crowd together.
      vec3 wisps = texture2D(uNoise, cloudAt * vec2(30.0, 15.0)).rgb;
      density += (wisps.r - 0.48) * 0.5 * smoothstep(0.2, 0.55, cosLat) * smoothstep(0.02, 0.3, density) * (1.0 - smoothstep(0.55, 1.0, density));
      ripple = wisps - 0.48;
      // Thicker cloud on the sunward side means this side is in shade.
      // Sunlight has faded to nothing before this limit, so the night side skips both.
      if (sunHeight > -0.19) {
        relief = clamp((density - texture2D(uClouds, cloudAt + towardSun * 0.005).r) * 1.9, -0.42, 0.3);
        // The drift is the same as for the cloud overhead: the two are neighbours.
        shadow = texture2D(uClouds, cloudAt + towardSun * 0.009 - towardEye * 0.006).r * 0.6 * (1.0 - 0.6 * uClear);
      }
    }
    float cloud = smoothstep(0.07, 0.95, density) * 0.96 * (1.0 - 0.84 * uClear);

    vec3 sunlight = sunlightThroughAir(sunHeight);
    // Light from the ground: direct sun, the blue sky, and a trace of moonlight.
    vec3 color = albedo * (sunlight * diffuse * 1.95 * (1.0 - shadow) +
      vec3(0.022, 0.036, 0.066) * daylight + vec3(0.008, 0.012, 0.022));
    // The Sun's reflection: a tight bright patch in a wide faint one, broken up
    // by waves and hidden by cloud. Water reflects more at a grazing angle.
    vec3 water = normalize(normal + (tangent * ripple.g + bitangent * ripple.b) * 0.09);
    vec3 halfVector = normalize(sun + view);
    float mirror = max(dot(water, halfVector), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - max(dot(view, halfVector), 0.0), 5.0);
    float glint = (glintLobe(mirror, 0.075) * 0.55 + glintLobe(mirror, 0.2) * 0.42) * fresnel;
    color += sunlight * vec3(1.0, 0.84, 0.58) * glint * ocean * 2.1 * daylight * (1.0 - shadow);
    // Snow keeps a faint starlit glow on the night side so the ice stays readable.
    color += vec3(0.05, 0.075, 0.12) * iceMask * (1.0 - daylight);
    // City lights are today's: they fade away from the present and under ice.
    // A blurred copy of the map spreads a glow around the big cities.
    float dark = (1.0 - smoothstep(-0.18, 0.04, sunHeight)) * uLights * (1.0 - iceMask);
    float city = 0.0;
    float glow = 0.0;
    if (dark > 0.0) {
      city = texture2D(uNight, vUv).r;
      glow = uDetail > 0.5 ? texture2D(uNight, vUv, 3.0).r : city;
    }
    color += (vec3(1.0, 0.63, 0.28) * pow(city, 1.25) * 2.3 + vec3(1.0, 0.45, 0.13) * glow * 0.4) * dark;

    // Clouds catch the light a little after sunset, being higher than the ground.
    vec3 cloudColor = sunlightThroughAir(sunHeight + 0.05) *
      (0.14 + 1.12 * pow(max(sunHeight, 0.0), 0.8)) * (0.78 + 0.34 * density) * (1.0 + relief) +
      vec3(0.03, 0.045, 0.075) * daylight + vec3(0.012, 0.017, 0.03);
    cloudColor += vec3(1.0, 0.5, 0.18) * glow * dark * 0.35;
    if (uDetail > 0.5) {
      float storm = smoothstep(0.45, 0.8, density) * (1.0 - smoothstep(-0.2, -0.06, sunHeight)) *
        (1.0 - smoothstep(34.0, 52.0, abs(lat)));
      if (storm > 0.01) cloudColor += vec3(0.75, 0.86, 1.25) * lightning(cloudAt) * storm * 1.6;
    }
    color = mix(color, cloudColor, cloud);

    // Haze: air dims what lies behind it and adds its own scattered blue, more
    // of both toward the rim, where the line of sight runs through more air.
    vec3 hazeDepth = AIR * airPath(facing);
    vec3 haze = airGlow(1.0 - exp(-hazeDepth), sunlightThroughAir(sunHeight + 0.05)) * airPhase(dot(view, sun));
    float edgeOn = 1.0 - facing;
    color = color * exp(-hazeDepth * 0.5) + haze * vec3(0.62, 0.7, 0.78) * (0.36 + 0.64 * edgeOn * edgeOn);
    // How much of this pixel belongs to a guide line, which the sunlight map leaves alone.
    float guide = 0.0;
    // The 65°N guide: gold where the Sun is up, ice blue where it is not.
    if (uRing > 0.003) {
      float d = abs(lat - 65.0);
      float w = max(fwidth(lat), 0.0005) * 1.3;
      float line = 1.0 - smoothstep(w * 0.4, w * 1.6, d);
      float halo = exp(-d / (w * 5.0)) * 0.2;
      float lit = smoothstep(-0.12, 0.2, sunHeight);
      vec3 ringColor = mix(vec3(0.42, 0.74, 1.0), vec3(3.0, 1.9, 0.55), lit);
      // Over the sunlight map the line turns white, so it stands clear of the colours.
      ringColor = mix(ringColor, vec3(2.6), uSunMap);
      color = mix(color, ringColor, clamp((line + halo) * uRing, 0.0, 1.0));
      guide = line * uRing;
    }
    if (uArctic > 0.003) {
      float d = abs(lat - (90.0 - uTiltDeg));
      float w = max(fwidth(lat), 0.0005) * 1.1;
      float dashes = step(0.5, fract(lon / 9.0));
      float line = (1.0 - smoothstep(w * 0.3, w * 1.2, d)) * dashes;
      color = mix(color, vec3(0.9, 0.96, 1.0) * 1.6, line * uArctic * 0.8);
      guide = max(guide, line * uArctic);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // The sunlight map goes on after tone mapping, in display colour, so the
    // globe shows exactly the colours of the legend. One colour per latitude:
    // it is the average over a full day, so the night side is painted too.
    if (uSunMap > 0.003) {
      vec3 map = sunlightRamp(dailySunlight(normalize(vLocal).y));
      // A little shading keeps the ball round and the coastlines readable. It
      // is broad on purpose: a sharp day and night line would read as data.
      map *= mix(0.74, 1.0, smoothstep(-0.7, 0.75, sunHeight)) * mix(1.0, 0.86, surface.b);
      gl_FragColor.rgb = mix(gl_FragColor.rgb, map, uSunMap * 0.94 * (1.0 - clamp(guide, 0.0, 1.0)));
    }
  }
`;

/** The shell passes the globe's centre and radius on, to measure heights from. */
export const atmosphereVertex = /* glsl */ `
  uniform float uShell;
  varying vec3 vWorld;
  varying vec4 vGlobe;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vGlobe = vec4(modelMatrix[3].xyz, length(modelMatrix[0].xyz) / uShell);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/**
 * The glow beyond the globe's edge. For each pixel it finds the point where the
 * line of sight passes closest to the ground: the height there sets how much
 * air it crosses, and the Sun's height there sets the colour of the light.
 */
export const atmosphereFragment = /* glsl */ `
  ${air}
  varying vec3 vWorld;
  varying vec4 vGlobe;
  void main() {
    vec3 ray = normalize(vWorld - cameraPosition);
    vec3 toEye = cameraPosition - vGlobe.xyz;
    vec3 closest = toEye - ray * dot(toEye, ray);
    float height = length(closest) / vGlobe.w - 1.0;
    if (height > 0.075) discard;
    float h = max(height, 0.0);
    vec3 sun = normalize(-vGlobe.xyz);
    float sunHeight = dot(normalize(closest), sun);
    float air = exp(-h / 0.0085);
    vec3 scattered = 1.0 - exp(-AIR * airPath(0.0) * air);
    // High air still catches the Sun after it has set on the ground below.
    vec3 light = sunlightThroughAir(sunHeight + 0.06 + h * 1.6);
    float cosine = dot(ray, sun);
    vec3 color = airGlow(scattered, light) * airPhase(cosine) * vec3(0.62, 0.7, 0.78);
    // Looking toward the Sun, the thin air lights up.
    color += light * air * pow(max(cosine, 0.0), 10.0) * vec3(1.0, 0.72, 0.45) * 1.4;
    // Airglow: a faint green line on the night side, seen from orbit.
    float layer = (h - 0.012) / 0.008;
    color += vec3(0.004, 0.013, 0.0095) * exp(-layer * layer) * (1.0 - smoothstep(-0.2, 0.05, sunHeight));
    gl_FragColor = vec4(color, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    // Colour is already weighted by how much air there is, so it is added as is
    // and the stars behind are dimmed by the same share. That share comes from
    // the encoded colour: any less, and a saved image clips the blue to white.
    // It is never quite solid, because the poster script looks for the solid globe.
    vec3 glow = gl_FragColor.rgb + dither(gl_FragCoord.xy);
    gl_FragColor = vec4(glow, clamp(max(glow.r, max(glow.g, glow.b)), 0.0, 0.96));
  }
`;

/**
 * Curtains of light around the magnetic poles. The mesh holds only numbers: how
 * far around the oval, how high, and which curtain. The foot is at the real 80 km
 * or so; the top is drawn about half as high again as a tall real one.
 */
export const auroraVertex = /* glsl */ `
  uniform float uTime;
  varying vec2 vCurtain;
  varying float vLayer;
  varying float vSunHeight;
  void main() {
    float around = position.x * 6.28318531;
    float layer = position.z;
    // North magnetic pole near 80.7°N 72.7°W; the southern one is opposite.
    float side = layer < 2.5 ? 1.0 : -1.0;
    vec3 pole = vec3(-0.04806, 0.98686, -0.15430) * side;
    vec3 east = normalize(vec3(pole.z, 0.0, -pole.x));
    vec3 north = cross(pole, east);
    float reach = 0.375 + 0.032 * mod(layer, 3.0) +
      0.036 * sin(around * 2.0 + uTime * 0.045 + layer * 1.9) +
      0.017 * sin(around * 7.0 - uTime * 0.08 + layer * 2.7) +
      0.0065 * sin(around * 23.0 + uTime * 0.21 + layer) +
      0.003 * sin(around * 51.0 - uTime * 0.33);
    vec3 direction = pole * cos(reach) + (east * cos(around) + north * sin(around)) * sin(reach);
    vec4 world = modelMatrix * vec4(direction * (1.013 + position.y * 0.062), 1.0);
    vec3 globe = modelMatrix[3].xyz;
    vSunHeight = dot(normalize(world.xyz - globe), normalize(-globe));
    vCurtain = position.xy;
    vLayer = layer;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

export const auroraFragment = /* glsl */ `
  uniform float uTime;
  uniform float uStrength;
  uniform sampler2D uNoise;
  varying vec2 vCurtain;
  varying float vLayer;
  varying float vSunHeight;
  void main() {
    float night = 1.0 - smoothstep(-0.24, -0.05, vSunHeight);
    if (night < 0.01) discard;
    float x = vCurtain.x;
    float rays = texture2D(uNoise, vec2(x * 13.0 + uTime * 0.004, 0.13 + vLayer * 0.17 + uTime * 0.011)).r;
    float threads = texture2D(uNoise, vec2(x * 47.0 - uTime * 0.012, 0.41 + vLayer * 0.23 + uTime * 0.03)).g;
    float patches = texture2D(uNoise, vec2(x * 2.0 - uTime * 0.0022, 0.67 + vLayer * 0.31 + uTime * 0.0016)).b;
    float light = smoothstep(0.36, 0.6, patches) * smoothstep(0.22, 0.68, rays * 0.6 + threads * 0.4);
    // Sharp at the foot, fading upward; stronger rays reach higher.
    float up = vCurtain.y;
    float fall = smoothstep(0.0, 0.07, up) * exp(-up * mix(6.0, 2.6, rays)) * (1.0 - smoothstep(0.75, 1.0, up));
    vec3 color = mix(vec3(0.1, 1.0, 0.42), vec3(0.62, 0.16, 0.72), smoothstep(0.16, 0.7, up));
    gl_FragColor = vec4(color, light * fall * night * uStrength);
    #include <colorspace_fragment>
  }
`;

export const sunFragment = /* glsl */ `
  ${common}
  // Triplanar noise avoids a pinched polar pattern on the solar surface.
  float solarNoise(vec3 p) {
    vec3 w = abs(normalize(p));
    w /= w.x + w.y + w.z;
    return texture2D(uNoise, p.yz).r * w.x + texture2D(uNoise, p.xz).g * w.y + texture2D(uNoise, p.xy).b * w.z;
  }
  void main() {
    vec3 p = normalize(vLocal);
    float facing = max(dot(normalize(vNormal), normalize(cameraPosition - vWorld)), 0.0);
    vec3 drift = vec3(uTime * 0.012, -uTime * 0.006, uTime * 0.004);
    float broad = solarNoise(p * 1.1 + drift * 0.2);
    // Cells finer than a pixel turn into a shimmering grid, so each layer fades
    // out before that: a small Sun is smooth, a large one shows its grain.
    float pixel = length(fwidth(p));
    vec3 swirl = p + (broad - 0.48) * 0.12;
    float cells = mix(0.48, solarNoise(swirl * 3.6 + drift), 1.0 - smoothstep(0.03, 0.12, pixel));
    float fine = 0.48;
    if (uDetail > 0.5)
      fine = mix(0.48, solarNoise(swirl * 10.0 - drift * 0.6), 1.0 - smoothstep(0.01, 0.045, pixel));
    float heat = smoothstep(0.3, 0.66, cells * 0.62 + fine * 0.38);
    vec3 color = mix(vec3(1.0, 0.56, 0.16), vec3(1.0, 0.92, 0.66), heat);
    color += vec3(0.4, 0.4, 0.35) * heat * heat * heat;
    float spots = smoothstep(0.6, 0.72, broad) * (1.0 - smoothstep(0.25, 0.6, abs(p.y)));
    color *= 1.0 - spots * 0.55;
    // The edge shows higher, cooler gas: dimmer, and redder because blue fades most.
    color *= 1.0 - vec3(0.0, 0.34, 0.7) * pow(max(1.0 - facing, 0.0), 1.4);
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

export const coronaVertex = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    // Billboard at the Sun's real depth: Earth and opaque guides can occlude it.
    vec4 center = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
    center.xy += position.xy * vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
    gl_Position = projectionMatrix * center;
  }
`;

/** The Sun's radius as a share of the corona plane's half width. */
export const CORONA_EDGE = 0.1;

export const coronaFragment = /* glsl */ `
  ${air}
  uniform float uTime;
  uniform float uDetail;
  uniform sampler2D uNoise;
  varying vec2 vUv;
  void main() {
    vec2 p = (vUv - 0.5) * 2.0;
    float radius = length(p);
    if (radius > 1.0) discard;
    // Distance from the Sun's edge in solar radii. The disc itself hides what
    // lies behind it, so the glow carries on underneath and the edge stays smooth.
    float away = max(radius / ${CORONA_EDGE.toFixed(1)} - 1.0, 0.0);
    float angle = atan(p.y, p.x) / 6.2831853 + 0.5;
    float rays = texture2D(uNoise, vec2(angle * 2.0, 0.23 + away * 0.012 - uTime * 0.004)).r;
    float threads = uDetail > 0.5
      ? texture2D(uNoise, vec2(angle * 6.0, 0.61 + away * 0.02 - uTime * 0.007)).g
      : 0.48;
    float streamers = smoothstep(0.28, 0.72, rays * 0.65 + threads * 0.35);
    float glow = 0.85 * exp(-away * 5.5) +
      0.34 * exp(-away * 1.5) * (0.45 + 1.1 * streamers) +
      0.075 * exp(-away * 0.48) * (0.7 + 0.6 * streamers);
    // The four soft spikes a camera adds around a very bright point.
    vec2 axes = abs(p);
    float spikes = exp(-axes.y * 95.0 - axes.x * 5.0) + exp(-axes.x * 95.0 - axes.y * 6.5);
    glow += spikes * 0.2 * min(uDetail, 1.0);
    glow *= 1.0 - smoothstep(0.6, 1.0, radius);
    vec3 color = mix(vec3(1.0, 0.36, 0.1), vec3(1.0, 0.8, 0.45), exp(-away * 1.1));
    gl_FragColor = vec4(color, clamp(glow + dither(gl_FragCoord.xy) * 1.5, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

/** Loops of glowing gas, drawn only where they stand clear of the disc. */
export const prominenceVertex = /* glsl */ `
  varying vec2 vUv;
  varying float vClear;
  void main() {
    vUv = uv;
    vec4 eye = modelViewMatrix * vec4(position, 1.0);
    vec3 centre = modelViewMatrix[3].xyz;
    vClear = 1.0 - smoothstep(0.12, 0.42, dot(normalize(eye.xyz - centre), normalize(-centre)));
    gl_Position = projectionMatrix * eye;
  }
`;

export const prominenceFragment = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  varying float vClear;
  void main() {
    float thread = pow(max(0.0, sin(vUv.y * 3.14159265)), 1.5);
    float roots = pow(max(0.0, sin(vUv.x * 3.14159265)), 0.3);
    float flow = 0.6 + 0.4 * sin(vUv.x * 38.0 - uTime * 1.2 + uSeed);
    gl_FragColor = vec4(1.0, 0.3 + flow * 0.16, 0.06, thread * roots * vClear * (0.45 + flow * 0.4));
    #include <colorspace_fragment>
  }
`;

export const starVertex = /* glsl */ `
  attribute vec4 star;
  uniform float uDpr;
  varying vec4 vStar;
  void main() {
    vStar = star;
    // The sky is infinitely far away: it turns with the camera and never shifts.
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = vec4(clip.xy, clip.w * 0.99999, clip.w);
    gl_PointSize = (2.0 + star.a * star.a * 8.0) * uDpr;
  }
`;

export const starFragment = /* glsl */ `
  varying vec4 vStar;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    // A sharp point of light; the brightest also get a faint halo.
    float core = exp(-r * r * mix(3.5, 26.0, vStar.a * vStar.a));
    float halo = (1.0 - smoothstep(0.0, 1.0, r)) * vStar.a * vStar.a * 0.3;
    gl_FragColor = vec4(vStar.rgb, (core + halo) * (0.28 + 1.5 * vStar.a) * (1.0 - smoothstep(0.85, 1.0, r)));
    #include <colorspace_fragment>
  }
`;

/**
 * Bends the flat strip around the sky. The Milky Way bulges toward the centre
 * of the galaxy, so the strip is widest there and leaves the rest alone.
 */
export const galaxyVertex = /* glsl */ `
  varying vec2 vGalactic;
  void main() {
    // The mesh stores galactic longitude and latitude; the matrix turns them to the sky.
    float around = position.x;
    float up = position.y * (0.58 + 0.42 * exp(-around * around / 0.9));
    vGalactic = vec2(around, up);
    vec3 direction = vec3(cos(up) * cos(around), sin(up), -cos(up) * sin(around));
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * mat3(modelMatrix) * direction, 1.0);
    gl_Position = vec4(clip.xy, clip.w * 0.99999, clip.w);
  }
`;

/** Lays the same strip flat across the map it is painted into. */
export const galaxyMapVertex = /* glsl */ `
  uniform float uReach;
  varying vec2 vGalactic;
  void main() {
    vGalactic = position.xy;
    gl_Position = vec4(position.x / 3.14159265, position.y / uReach, 0.0, 1.0);
  }
`;

/**
 * The slow part of the Milky Way. This sky never changes, so it is painted once
 * into a map: how warm the colour is, how much glowing hydrogen, how dense the
 * star clouds are, and the square root of the brightness, which keeps the faint
 * parts free of steps.
 */
export const galaxyMapFragment = /* glsl */ `
  uniform sampler2D uNoise;
  uniform float uReach;
  varying vec2 vGalactic;
  void main() {
    float l = vGalactic.x;
    float b = vGalactic.y;
    vec2 uv = vec2(l, b) * 0.4774648;
    vec3 broad = texture2D(uNoise, uv).rgb;
    vec3 mid = texture2D(uNoise, uv * 3.0 + 0.31).rgb;
    float fine = texture2D(uNoise, uv * 9.0 + 0.17).r;
    float centre = exp(-l * l / 0.32);
    float inner = exp(-l * l / 2.2);
    float width = 0.1 + 0.05 * inner + 0.12 * centre + (broad.g - 0.48) * 0.09;
    float band = exp(-pow(abs(b) / width, 1.5));
    float light = band * (0.3 + 0.55 * inner + 0.6 * centre);
    // Dust in the plane, in front of the light behind it.
    float across = (b + (broad.b - 0.48) * 0.16) / 0.075;
    float lane = exp(-across * across);
    float dust = lane * smoothstep(0.36, 0.62, mid.g * 0.6 + fine * 0.4) * (0.35 + 0.6 * inner);
    light *= 1.0 - dust * 0.85;
    // Young blue stars along the arms, old yellow ones and reddening dust inward.
    float warm = clamp(centre * 0.9 + inner * (broad.b - 0.3) * 1.5 + dust * 0.6, 0.0, 1.0);
    float hydrogen = smoothstep(0.56, 0.7, mid.b) * band * 0.6;
    float reach = uReach * (0.58 + 0.42 * exp(-l * l / 0.9));
    light *= 1.0 - smoothstep(0.72, 0.98, abs(b) / reach);
    gl_FragColor = vec4(warm, hydrogen, broad.r * 0.36 + mid.r * 0.34, sqrt(clamp(light * 0.7, 0.0, 1.0)));
  }
`;

export const galaxyFragment = /* glsl */ `
  ${air}
  uniform sampler2D uMap;
  uniform sampler2D uNoise;
  uniform float uReach;
  varying vec2 vGalactic;
  void main() {
    vec4 map = texture2D(uMap, vec2(vGalactic.x / 6.2831853, vGalactic.y / (2.0 * uReach)) + 0.5);
    // Detail finer than the map can hold: torn edges on the star clouds, and
    // the grain of too many stars to tell apart.
    vec2 fine = texture2D(uNoise, vGalactic * 4.2971832 + 0.17).rg;
    float clouds = 0.1 + 1.3 * smoothstep(0.34, 0.66, map.b + fine.r * 0.3);
    clouds *= 0.45 + 1.1 * smoothstep(0.25, 0.75, fine.g * 0.6 + fine.r * 0.4);
    float light = map.a * map.a / 0.7 * clouds;
    vec3 color = mix(vec3(0.4, 0.56, 1.0), vec3(1.0, 0.66, 0.38), map.r);
    // A few red clouds of glowing hydrogen.
    color = mix(color, vec3(1.0, 0.24, 0.4), map.g);
    gl_FragColor = vec4(color, clamp(light * 0.31 + dither(gl_FragCoord.xy) * 2.0, 0.0, 1.0));
    #include <colorspace_fragment>
  }
`;

/**
 * Motes of dust between the planets. They fill a box that travels with the
 * camera, so a flight from one chapter to the next has something to pass.
 */
export const dustVertex = /* glsl */ `
  attribute float seed;
  uniform float uTime;
  uniform float uDpr;
  varying float vLight;
  const float BOX = 9.0;
  void main() {
    vec3 drift = vec3(sin(seed * 40.0), cos(seed * 71.0), sin(seed * 23.0)) * uTime * 0.012;
    vec3 near = mod(position * BOX + drift - cameraPosition, BOX) - BOX * 0.5;
    vec3 world = near + cameraPosition;
    vec4 eye = viewMatrix * vec4(world, 1.0);
    float depth = -eye.z;
    // Dust scatters light forward: it shows best with the Sun behind it.
    float toward = dot(normalize(near), normalize(-cameraPosition));
    vLight = (0.35 + 0.9 * pow(max(toward, 0.0), 3.0)) *
      smoothstep(0.5, 1.6, depth) * (1.0 - smoothstep(2.8, BOX * 0.5, length(near)));
    gl_Position = projectionMatrix * eye;
    gl_PointSize = clamp((1.6 + seed * 3.0) / max(depth, 0.2), 1.0, 3.2) * uDpr;
  }
`;

export const dustFragment = /* glsl */ `
  uniform float uStrength;
  varying float vLight;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    gl_FragColor = vec4(1.0, 0.86, 0.66, (1.0 - smoothstep(0.1, 1.0, r)) * vLight * uStrength);
    #include <colorspace_fragment>
  }
`;
