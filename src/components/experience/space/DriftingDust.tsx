"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, type ShaderMaterial } from "three";
import {
  animationTime,
  useAmbientTime,
  useGraphicsQuality,
} from "./SceneRuntime";
import { useSceneFrame } from "./SceneState";
import { dustFragment, dustVertex } from "./shaders";

const COUNT = 420;

function motes() {
  let seed = 90127;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  return {
    positions: Float32Array.from({ length: COUNT * 3 }, random),
    seeds: Float32Array.from({ length: COUNT }, random),
  };
}

/** Faint motes near the camera. Standing still they hardly show; in flight they stream past. */
export function DriftingDust() {
  const frame = useSceneFrame();
  const ambient = useAmbientTime();
  const quality = useGraphicsQuality();
  const material = useRef<ShaderMaterial>(null);
  const data = useMemo(() => motes(), []);
  const uniforms = useMemo(
    () => ({ uTime: { value: 0 }, uDpr: { value: 1 }, uStrength: { value: 0 } }),
    [],
  );
  useFrame(({ gl }) => {
    const live = material.current?.uniforms;
    if (!live) return;
    live.uTime.value = animationTime(ambient.current);
    live.uDpr.value = gl.getPixelRatio();
    live.uStrength.value = 0.42 * (1 - frame.sunMap);
  });
  if (quality === "low") return null;
  return (
    <points name="dust" frustumCulled={false} renderOrder={5}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" args={[data.positions, 3]} />
        <bufferAttribute attach="attributes-seed" args={[data.seeds, 1]} />
      </bufferGeometry>
      <shaderMaterial
        ref={material}
        uniforms={uniforms}
        vertexShader={dustVertex}
        fragmentShader={dustFragment}
        transparent
        depthWrite={false}
        blending={AdditiveBlending}
      />
    </points>
  );
}
