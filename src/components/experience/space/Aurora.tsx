"use client";

import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  type ShaderMaterial,
  type Texture,
} from "three";
import { animationTime, useAmbientTime } from "./SceneRuntime";
import { useSceneFrame } from "./SceneState";
import { auroraFragment, auroraVertex } from "./shaders";

const STEPS = 320;
/** Three curtains around each magnetic pole. */
const CURTAINS = 6;

/** Each vertex holds how far around the pole it sits, foot or top, and its curtain. */
function curtainGeometry() {
  const positions = new Float32Array(CURTAINS * (STEPS + 1) * 2 * 3);
  const indices: number[] = [];
  let at = 0;
  for (let curtain = 0; curtain < CURTAINS; curtain++) {
    for (let step = 0; step <= STEPS; step++) {
      if (step < STEPS) {
        const a = at / 3;
        indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
      positions.set([step / STEPS, 0, curtain, step / STEPS, 1, curtain], at);
      at += 6;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

/** Northern and southern lights. They only show where it is night. */
export function Aurora({ noise }: { noise: Texture }) {
  const frame = useSceneFrame();
  const ambient = useAmbientTime();
  const material = useRef<ShaderMaterial>(null);
  const geometry = useMemo(() => curtainGeometry(), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  const uniforms = useMemo(
    () => ({
      uTime: { value: 0 },
      uStrength: { value: 1 },
      uNoise: { value: noise },
    }),
    [noise],
  );
  useFrame(() => {
    const live = material.current?.uniforms;
    if (!live) return;
    live.uTime.value = animationTime(ambient.current);
    // The sunlight map is a chart: nothing decorative on top of it.
    live.uStrength.value = 1 - frame.sunMap;
  });
  return (
    // The shader places the vertices, so the stored ones say nothing about the bounds.
    <mesh name="aurora" geometry={geometry} frustumCulled={false} renderOrder={4}>
      <shaderMaterial
        ref={material}
        vertexShader={auroraVertex}
        fragmentShader={auroraFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={DoubleSide}
        blending={AdditiveBlending}
      />
    </mesh>
  );
}
