"use client";

import { useMemo, useRef, type ReactNode, type RefObject } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import { Group, Mesh, Vector3, type Camera, type Object3D } from "three";
import {
  aphelionDistanceAu,
  degreesToRadians,
  orbitRadius,
  perihelionDistanceAu,
} from "@/lib/orbital/geometry";
import { PRESENT_PARAMETERS } from "@/lib/orbital/insolation";
import type { OrbitalVisualFocus } from "@/lib/orbital/types";
import { Earth } from "./Earth";
import { createLabelProjection, labelRoom, type LabelBox } from "./labelProjection";
import type { Ui } from "@/i18n/ui";
import { bodyOrientation } from "./orientation";
import { ParamLine } from "./ParamLine";
import { animationTime, useAmbientTime } from "./SceneRuntime";
import {
  FOCUSES,
  SEMI_MAJOR_AXIS,
  axisDirection,
  axisLength,
  orbitPoint,
  useSceneFrame,
  type SceneFrame,
} from "./SceneState";
import { Sun } from "./Sun";
import type { SpaceTextures } from "./textures";

const UP = new Vector3(0, 1, 0);
const BRASS = "#d8b56a";
const GOLD = "#ffd97a";
const ICE = "#85c7f2";
const SUN = "#f08a4b";
const TODAY = "#b7c3d6";

type Weights = Partial<Record<OrbitalVisualFocus, number>>;
function blend(frame: SceneFrame, values: Weights) {
  let sum = 0;
  for (const focus of FOCUSES) sum += frame.weight[focus] * (values[focus] ?? 0);
  return sum;
}

/** A DOM label that follows a point in the scene and fades with the active view. */
function Label({
  place,
  weight,
  fade,
  boxRef,
  avoidRef,
  className = "",
  children,
}: {
  place: (frame: SceneFrame, out: Vector3, camera: Camera) => void;
  weight: Weights;
  /** Optional extra fade, 0 to 1, for example when another label is nearby. */
  fade?: (frame: SceneFrame) => number;
  /** Where this label is on screen, for one that has to keep clear of it. */
  boxRef?: RefObject<LabelBox | null>;
  /** A more important label: this one fades out while the two would overlap. */
  avoidRef?: RefObject<LabelBox | null>;
  className?: string;
  children: ReactNode;
}) {
  const frame = useSceneFrame();
  const anchor = useRef<Group>(null);
  const element = useRef<HTMLSpanElement>(null);
  const visible = useRef(false);
  const ownBox = useRef<LabelBox | null>(null);
  const project = useMemo(() => {
    const calculate = createLabelProjection();
    return (object: Object3D, camera: Camera, size: { width: number; height: number }) => {
      const position = calculate(object, camera, size, visible.current);
      if (ownBox.current) [ownBox.current.x, ownBox.current.y] = position;
      return position;
    };
  }, []);
  useFrame(({ camera }) => {
    let opacity = blend(frame, weight) * (fade ? fade(frame) : 1);
    visible.current = opacity >= 0.03;
    if (!visible.current) ownBox.current = null;
    else if (!ownBox.current && element.current) {
      const { offsetWidth: width, offsetHeight: height } = element.current;
      ownBox.current = { x: 0, y: 0, width, height };
    }
    if (boxRef) boxRef.current = ownBox.current;
    if (visible.current && anchor.current)
      place(frame, anchor.current.position, camera);
    if (avoidRef?.current && ownBox.current)
      opacity *= labelRoom(ownBox.current, avoidRef.current);
    if (element.current) {
      const style = element.current.style;
      const nextOpacity = visible.current ? opacity.toFixed(3) : "0";
      const visibility = visible.current ? "visible" : "hidden";
      if (style.opacity !== nextOpacity) style.opacity = nextOpacity;
      if (style.visibility !== visibility) style.visibility = visibility;
    }
  }, -1);
  return (
    <group ref={anchor}>
      <Html
        center
        calculatePosition={project}
        zIndexRange={[2, 0]}
        style={{ pointerEvents: "none" }}
      >
        <span ref={element} className={`space-label ${className}`}>
          {children}
        </span>
      </Html>
    </group>
  );
}

function Marker({
  color,
  place,
  weight,
  size = 0.1,
}: {
  color: string;
  place: (frame: SceneFrame, out: Vector3) => void;
  weight: Weights;
  size?: number;
}) {
  const frame = useSceneFrame();
  const mesh = useRef<Mesh>(null);
  useFrame(() => {
    if (!mesh.current) return;
    place(frame, mesh.current.position);
    mesh.current.scale.setScalar(Math.max(0.0001, blend(frame, weight) * size));
  });
  return (
    <mesh ref={mesh}>
      <sphereGeometry args={[1, 18, 18]} />
      <meshBasicMaterial color={color} toneMapped={false} />
    </mesh>
  );
}

/** 0 when Earth sits on the point, 1 once it is a little way off. */
function awayFrom(frame: SceneFrame, x: number, z: number) {
  const distance = Math.hypot(frame.earthLocal.x - x, frame.earthLocal.z - z);
  return Math.min(1, Math.max(0, (distance - 0.9) / 1.2));
}

const scratch = {
  a: new Vector3(),
  b: new Vector3(),
  c: new Vector3(),
  d: new Vector3(),
};

function SunRay({ index, count }: { index: number; count: number }) {
  const offset = (index / (count - 1) - 0.5) * 1.8;
  const ambient = useAmbientTime();
  return (
    <ParamLine
      kind="segment"
      color="#ffd9a0"
      width={1.4}
      glow
      update={(u, frame) => {
        const toSun = scratch.a.copy(frame.earthLocal).multiplyScalar(-1);
        const distance = toSun.length();
        toSun.normalize();
        const lateral = scratch.b.copy(UP).multiplyScalar(offset * frame.radius);
        u.uP.value.set(
          frame.earthLocal.x + toSun.x * (distance - 0.7) + lateral.x,
          frame.earthLocal.y + toSun.y * (distance - 0.7) + lateral.y,
          frame.earthLocal.z + toSun.z * (distance - 0.7) + lateral.z,
          0,
        );
        u.uQ.value.set(
          frame.earthLocal.x + lateral.x,
          frame.earthLocal.y + lateral.y,
          frame.earthLocal.z + lateral.z,
          0,
        );
        u.uGradient.value = 1;
        // Neighbouring rays run a little out of step.
        u.uFlow.value = animationTime(ambient.current) * 0.45 + index * 0.37;
        u.uOpacity.value = blend(frame, { tilt: 0.5, idea: 0.12 });
      }}
    />
  );
}

function EarthSystem({ textures }: { textures: SpaceTextures }) {
  const frame = useSceneFrame();
  const earth = useRef<Group>(null);
  const body = useRef<Group>(null);
  const arcFrame = useRef<Group>(null);
  const summerRing = useRef<Mesh>(null);
  const tip = useRef<Mesh>(null);

  useFrame(() => {
    earth.current?.position.copy(frame.earthLocal);
    if (body.current)
      bodyOrientation(frame.axisLocal, frame.yaw, body.current.quaternion);
    if (arcFrame.current) {
      arcFrame.current.position.copy(frame.earthLocal);
      arcFrame.current.rotation.y = -(frame.peri + Math.PI / 2);
    }
    if (summerRing.current) {
      summerRing.current.position.copy(frame.earthLocal);
      summerRing.current.scale.setScalar(
        Math.max(0.0001, blend(frame, { direction: 1 }) * frame.radius * 1.5),
      );
    }
    if (tip.current) {
      tip.current.position
        .copy(frame.earthLocal)
        .addScaledVector(frame.axisLocal, axisLength(frame));
      tip.current.scale.setScalar(
        Math.max(0.0001, blend(frame, { direction: 1, tilt: 0.5 }) * 0.08),
      );
    }
  });

  return (
    <>
      <group ref={earth}>
        <group ref={body}>
          <Earth textures={textures} />
        </group>
      </group>

      {/* Axis now, and today's axis for comparison */}
      <ParamLine
        kind="segment"
        color={GOLD}
        width={2.4}
        update={(u, f) => {
          const length = axisLength(f);
          u.uP.value.set(
            f.earthLocal.x - f.axisLocal.x * length,
            f.earthLocal.y - f.axisLocal.y * length,
            f.earthLocal.z - f.axisLocal.z * length,
            0,
          );
          u.uQ.value.set(
            f.earthLocal.x + f.axisLocal.x * length,
            f.earthLocal.y + f.axisLocal.y * length,
            f.earthLocal.z + f.axisLocal.z * length,
            0,
          );
          u.uOpacity.value = blend(f, {
            tilt: 1,
            direction: 0.95,
            shape: 0.55,
            timeline: 0.75,
            combined: 0.6,
          });
        }}
      />
      <ParamLine
        kind="segment"
        color={TODAY}
        width={1.6}
        dash={14}
        update={(u, f) => {
          const length = axisLength(f);
          const today = axisDirection(
            degreesToRadians(PRESENT_PARAMETERS.obliquityDeg),
            f.peri,
            scratch.c,
          );
          u.uP.value.set(
            f.earthLocal.x - today.x * length,
            f.earthLocal.y - today.y * length,
            f.earthLocal.z - today.z * length,
            0,
          );
          u.uQ.value.set(
            f.earthLocal.x + today.x * length,
            f.earthLocal.y + today.y * length,
            f.earthLocal.z + today.z * length,
            0,
          );
          u.uOpacity.value = blend(f, { tilt: 0.85 });
        }}
      />
      <ParamLine
        kind="segment"
        color={TODAY}
        width={1.2}
        dash={10}
        update={(u, f) => {
          const length = axisLength(f);
          u.uP.value.set(f.earthLocal.x, f.earthLocal.y - length, f.earthLocal.z, 0);
          u.uQ.value.set(f.earthLocal.x, f.earthLocal.y + length, f.earthLocal.z, 0);
          u.uOpacity.value = blend(f, { tilt: 0.4 });
        }}
      />
      {/* Tilt angle, measured from the vertical */}
      <group ref={arcFrame}>
        <ParamLine
          kind="arc"
          color="#ffb25a"
          width={2.6}
          segments={36}
          update={(u, f) => {
            u.uP.value.set(axisLength(f) * 0.82, 0, 0, f.tilt);
            u.uOpacity.value = blend(f, { tilt: 1 });
          }}
        />
      </group>

      {/* Precession: the axis tip circles around the vertical */}
      <ParamLine
        kind="ring"
        color={BRASS}
        width={1.6}
        segments={96}
        dash={36}
        update={(u, f) => {
          const length = axisLength(f);
          u.uP.value.set(length * Math.sin(f.tilt), length * Math.cos(f.tilt), 0, Math.PI * 2);
          u.uQ.value.set(f.earthLocal.x, f.earthLocal.y, f.earthLocal.z, 0);
          u.uOpacity.value = blend(f, { direction: 0.8 });
        }}
      />
      <mesh ref={tip}>
        <sphereGeometry args={[1, 14, 14]} />
        <meshBasicMaterial color={GOLD} toneMapped={false} />
      </mesh>
      <mesh ref={summerRing} rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.92, 1, 64]} />
        <meshBasicMaterial color={GOLD} toneMapped={false} transparent opacity={0.9} />
      </mesh>

      {Array.from({ length: 5 }, (_, index) => (
        <SunRay key={index} index={index} count={5} />
      ))}
    </>
  );
}

const SEASONS = [
  { key: "spring", longitude: 0 },
  { key: "summer", longitude: 90 },
  { key: "autumn", longitude: 180 },
  { key: "winter", longitude: 270 },
] as const;

export function OrbitScene({
  textures,
  labels,
}: {
  textures: SpaceTextures;
  labels: Ui["scene"];
}) {
  const a = SEMI_MAJOR_AXIS;
  const todayAnomaly =
    (3 * Math.PI) / 2 - degreesToRadians(PRESENT_PARAMETERS.earthPerihelionLongitudeDeg);
  const live = useRef<HTMLSpanElement>(null);
  const closest = useRef<HTMLElement>(null);
  const farthest = useRef<HTMLElement>(null);
  const tilt = useRef<HTMLSpanElement>(null);
  const summerBox = useRef<LabelBox>(null);
  const todayBox = useRef<LabelBox>(null);
  const frame = useSceneFrame();
  useFrame(() => {
    // Readouts use the requested orbit, just like the controls, while geometry
    // follows the eased frame. Updating text here avoids rebuilding every guide
    // and Html root for each clock tick or slider input.
    const trueE = frame.targets.trueEccentricity;
    const decimal = labels.decimal;
    const write = (value: number, digits: number) =>
      value.toFixed(digits).replace(".", decimal);
    writeReadout(live.current, `${write(orbitRadius(frame.anomaly, trueE), 3)} AU`);
    writeReadout(closest.current, `${write(perihelionDistanceAu(trueE), 3)} AU`);
    writeReadout(farthest.current, `${write(aphelionDistanceAu(trueE), 3)} AU`);
    writeReadout(tilt.current, `${write(frame.targets.obliquityDeg, 2)}°`);
  });

  return (
    <>
      <Sun noise={textures.noise} />

      {/* Orbits */}
      <ParamLine
        kind="ellipse"
        color={BRASS}
        width={2.2}
        segments={180}
        update={(u, f) => {
          const b = a * Math.sqrt(1 - f.e * f.e);
          u.uP.value.set(a, b, a * f.e, 0);
          // Earth's place on the ring, as the ring's own parameter: the glow
          // trails behind it while it travels.
          u.uHead.value =
            Math.atan2(f.earthLocal.z / b, (f.earthLocal.x + a * f.e) / a) / (2 * Math.PI);
          u.uTrail.value = f.travel;
          u.uOpacity.value = blend(f, {
            hero: 0,
            idea: 0.12,
            shape: 1,
            tilt: 0.1,
            direction: 0.9,
            timeline: 0.9,
            combined: 0.9,
          });
        }}
      />
      <ParamLine
        kind="ellipse"
        color={TODAY}
        width={1.6}
        segments={180}
        dash={70}
        update={(u, f) => {
          const b = a * Math.sqrt(1 - f.presentE * f.presentE);
          u.uP.value.set(a, b, a * f.presentE, 0);
          u.uOpacity.value = blend(f, { shape: 0.85 });
        }}
      />

      {/* Closest and farthest points */}
      <ParamLine
        kind="segment"
        color={SUN}
        width={1.6}
        update={(u, f) => {
          u.uP.value.set(0, 0, 0, 0);
          u.uQ.value.set(a * (1 - f.e), 0, 0, 0);
          u.uOpacity.value = blend(f, { shape: 0.8, direction: 0.5, timeline: 0.35 });
        }}
      />
      <ParamLine
        kind="segment"
        color={ICE}
        width={1.6}
        update={(u, f) => {
          u.uP.value.set(0, 0, 0, 0);
          u.uQ.value.set(-a * (1 + f.e), 0, 0, 0);
          u.uOpacity.value = blend(f, { shape: 0.65, direction: 0.4, timeline: 0.3 });
        }}
      />
      <Marker
        color={SUN}
        size={0.12}
        weight={{ shape: 1, direction: 0.9, timeline: 0.6 }}
        place={(f, out) => out.set(a * (1 - f.e), 0, 0)}
      />
      <Marker
        color={ICE}
        size={0.12}
        weight={{ shape: 1, direction: 0.9, timeline: 0.6 }}
        place={(f, out) => out.set(-a * (1 + f.e), 0, 0)}
      />
      <Label
        weight={{ shape: 1 }}
        fade={(f) => awayFrom(f, a * (1 - f.e), 0)}
        place={(f, out) => out.set(a * (1 - f.e), 0, 0.75)}
      >
        {labels.closest}
        <small ref={closest} />
      </Label>
      <Label
        weight={{ shape: 1 }}
        fade={(f) => awayFrom(f, -a * (1 + f.e), 0)}
        className="space-label--ice"
        place={(f, out) => out.set(-a * (1 + f.e), 0, 0.75)}
      >
        {labels.farthest}
        <small ref={farthest} />
      </Label>

      {/* Where northern summer falls */}
      <ParamLine
        kind="segment"
        color={BRASS}
        width={2}
        update={(u, f) => {
          u.uP.value.set(0, 0, 0, 0);
          u.uQ.value.set(f.earthLocal.x, f.earthLocal.y, f.earthLocal.z, 0);
          u.uOpacity.value = blend(f, { direction: 0.9, combined: 0.3, timeline: 0.4 });
        }}
      />
      <ParamLine
        kind="segment"
        color={TODAY}
        width={1.4}
        dash={24}
        update={(u, f) => {
          const r = orbitRadius(todayAnomaly, f.e) * a;
          const point = orbitPoint(r, todayAnomaly, scratch.d);
          u.uP.value.set(0, 0, 0, 0);
          u.uQ.value.set(point.x, point.y, point.z, 0);
          u.uOpacity.value = blend(f, { direction: 0.75 });
        }}
      />
      <Label
        weight={{ direction: 1 }}
        fade={(f) => {
          const point = orbitPoint(orbitRadius(todayAnomaly, f.e) * a, todayAnomaly, scratch.d);
          return Math.min(1, Math.max(0, (point.distanceTo(f.earthLocal) - 0.8) / 1.4));
        }}
        boxRef={todayBox}
        avoidRef={summerBox}
        className="space-label--today"
        place={(f, out) =>
          orbitPoint(orbitRadius(todayAnomaly, f.e) * a * 1.12 + 0.35, todayAnomaly, out)
        }
      >
        {labels.summerToday}
      </Label>
      {SEASONS.map(({ key, longitude }) => (
        <Label
          key={key}
          weight={{ direction: key === "summer" ? 0 : 0.85 }}
          avoidRef={todayBox}
          place={(f, out) => {
            const anomaly = degreesToRadians(longitude + 180) - f.peri;
            return orbitPoint(orbitRadius(anomaly, f.e) * a + 0.65, anomaly, out);
          }}
        >
          {labels[key]}
        </Label>
      ))}

      <EarthSystem textures={textures} />

      {/* Labels that follow Earth */}
      <Label
        weight={{ direction: 1 }}
        boxRef={summerBox}
        className="space-label--summer"
        place={(f, out) => {
          out.copy(f.earthLocal);
          out.y += f.radius * 2.6 + 0.55;
        }}
      >
        {labels.northernSummer}
      </Label>
      <Label
        weight={{ shape: 1 }}
        place={(f, out) => {
          // On the outside of the orbit: above Earth on the far half and below it
          // on the near half, clear of the labels at the closest and farthest points.
          const near = Math.min(1, Math.max(-1, f.earthLocal.z));
          const side = Math.sign(f.earthLocal.x) * Math.sqrt(1 - near * near);
          out
            .copy(f.earthLocal)
            .add(scratch.b.set(side * (f.radius + 1), 0, near * (f.radius + 0.5)));
        }}
      >
        <span ref={live} />
      </Label>
      <Label
        weight={{ tilt: 1 }}
        place={(f, out) => {
          const half = f.tilt / 2;
          out
            .set(-Math.sin(half), Math.cos(half), 0)
            .applyAxisAngle(UP, -(f.peri + Math.PI / 2))
            .multiplyScalar(axisLength(f) * 1.1)
            .add(f.earthLocal);
        }}
      >
        <span ref={tilt} />
      </Label>
      <Label
        weight={{ tilt: 1, idea: 1 }}
        className="space-label--ring"
        place={(f, out, camera) => {
          // The ring point that faces the camera, found in world space.
          const facing = scratch.a.copy(camera.position).sub(f.earth);
          facing.addScaledVector(f.axis, -facing.dot(f.axis)).normalize();
          out
            .copy(f.earth)
            .addScaledVector(f.axis, f.radius * Math.sin(degreesToRadians(65)))
            // From the side the label hangs just under the line. From above, that
            // same step would carry it more than twenty degrees south.
            .addScaledVector(
              facing,
              f.radius * Math.cos(degreesToRadians(65)) + 0.28 * f.weight.tilt,
            )
            .applyAxisAngle(UP, -f.yaw);
        }}
      >
        65°N
      </Label>
    </>
  );
}

function writeReadout(element: HTMLElement | null, text: string) {
  if (element && element.textContent !== text) element.textContent = text;
}
