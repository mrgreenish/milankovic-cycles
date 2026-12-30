"use client";

import { useEffect, useState } from "react";
import { useThree } from "@react-three/fiber";
import type { SpaceTextures } from "./textures";
import { uploadMaps } from "./uploadMaps";

/** Long enough for a slow driver; after this the scene shows and compiles as it draws. */
const WARM_UP_LIMIT_MS = 4000;

/**
 * False until the scene can be drawn without a stall. The maps are handed to
 * the GPU one per frame, and the driver compiles the shaders in the background,
 * where the first visible frame would otherwise wait for all of it at once.
 */
export function useWarmScene(textures: SpaceTextures | null) {
  const get = useThree((state) => state.get);
  const [warm, setWarm] = useState(false);
  useEffect(() => {
    if (!textures || warm) return;
    let cancelled = false;
    const { gl, scene, camera } = get();
    const prepare = async () => {
      const compiled = gl.compileAsync(scene, camera);
      await uploadMaps(gl, Object.values(textures), () => cancelled);
      await compiled;
    };
    const limit = new Promise((resolve) => setTimeout(resolve, WARM_UP_LIMIT_MS));
    const show = () => {
      if (!cancelled) setWarm(true);
    };
    // A failure here is not final: drawing the scene reports the real error.
    Promise.race([prepare(), limit]).then(show, show);
    return () => {
      cancelled = true;
    };
  }, [textures, warm, get]);
  return warm;
}
