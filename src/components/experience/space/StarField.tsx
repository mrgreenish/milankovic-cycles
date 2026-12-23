"use client";

import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  AdditiveBlending,
  Camera,
  DoubleSide,
  Mesh,
  NoBlending,
  PlaneGeometry,
  RepeatWrapping,
  ShaderMaterial,
  WebGLRenderTarget,
  type Texture,
  type WebGLRenderer,
} from "three";
import { useGraphicsQuality } from "./SceneRuntime";
import {
  galaxyFragment,
  galaxyMapFragment,
  galaxyMapVertex,
  galaxyVertex,
  starFragment,
  starVertex,
} from "./shaders";
import { BRIGHT_STARS, buildStars, galacticFrame } from "./sky";

/** Half the width of the drawn band at its widest, in radians: about 32° each side of the plane. */
const GALAXY_REACH = 0.56;

/** Paints the band into its map. Nothing in it moves, so once is enough. */
function paintGalaxy(gl: WebGLRenderer, noise: Texture, map: WebGLRenderTarget) {
  const geometry = new PlaneGeometry(Math.PI * 2, GALAXY_REACH * 2);
  const material = new ShaderMaterial({
    vertexShader: galaxyMapVertex,
    fragmentShader: galaxyMapFragment,
    uniforms: { uNoise: { value: noise }, uReach: { value: GALAXY_REACH } },
    blending: NoBlending,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  const before = gl.getRenderTarget();
  gl.setRenderTarget(map);
  gl.render(mesh, new Camera());
  gl.setRenderTarget(before);
  geometry.dispose();
  material.dispose();
}

/** A strip of sky along the Milky Way, so the rest of the picture costs nothing. */
function MilkyWay({ noise }: { noise: Texture }) {
  const gl = useThree((state) => state.gl);
  const geometry = useMemo(
    // Longitude along X and latitude along Y; the shader bends it around the sky.
    () => new PlaneGeometry(Math.PI * 2, GALAXY_REACH * 2, 96, 8),
    [],
  );
  useEffect(() => () => geometry.dispose(), [geometry]);
  const map = useMemo(
    () =>
      new WebGLRenderTarget(2048, 366, {
        depthBuffer: false,
        wrapS: RepeatWrapping,
      }),
    [],
  );
  useLayoutEffect(() => {
    paintGalaxy(gl, noise, map);
    return () => map.dispose();
  }, [gl, noise, map]);
  const matrix = useMemo(() => galacticFrame(), []);
  const uniforms = useMemo(
    () => ({
      uMap: { value: map.texture },
      uNoise: { value: noise },
      uReach: { value: GALAXY_REACH },
    }),
    [map, noise],
  );
  return (
    <mesh
      name="milky-way"
      geometry={geometry}
      matrix={matrix}
      matrixAutoUpdate={false}
      frustumCulled={false}
      renderOrder={-11}
    >
      <shaderMaterial
        vertexShader={galaxyVertex}
        fragmentShader={galaxyFragment}
        uniforms={uniforms}
        transparent
        depthWrite={false}
        side={DoubleSide}
        blending={AdditiveBlending}
      />
    </mesh>
  );
}

export function StarField({ noise }: { noise: Texture | null }) {
  const stars = useMemo(() => buildStars(), []);
  const material = useRef<ShaderMaterial>(null);
  const quality = useGraphicsQuality();
  const uniforms = useMemo(() => ({ uDpr: { value: 1 } }), []);
  useFrame(({ gl }) => {
    if (material.current)
      material.current.uniforms.uDpr.value = gl.getPixelRatio();
  });
  return (
    <>
      {noise && quality !== "low" ? <MilkyWay noise={noise} /> : null}
      <points name="distant-stars" frustumCulled={false} renderOrder={-10}>
        <bufferGeometry
          drawRange={{
            start: 0,
            count: quality === "low" ? BRIGHT_STARS.length + 900 : stars.count,
          }}
        >
          <bufferAttribute attach="attributes-position" args={[stars.positions, 3]} />
          <bufferAttribute attach="attributes-star" args={[stars.colors, 4]} />
        </bufferGeometry>
        <shaderMaterial
          ref={material}
          uniforms={uniforms}
          vertexShader={starVertex}
          fragmentShader={starFragment}
          transparent
          depthWrite={false}
          blending={AdditiveBlending}
        />
      </points>
    </>
  );
}
