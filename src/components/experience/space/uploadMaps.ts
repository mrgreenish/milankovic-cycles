import type { Texture, WebGLRenderer } from "three";

const nextFrame = () =>
  new Promise<void>((resolve) => {
    // A hidden tab gets no animation frames, and must not wait for one.
    const timer = setTimeout(resolve, 100);
    requestAnimationFrame(() => {
      clearTimeout(timer);
      resolve();
    });
  });

/** Hands the maps to the GPU one per frame. The first frame to use them would otherwise wait for all of them at once. */
export async function uploadMaps(
  gl: WebGLRenderer,
  maps: readonly Texture[],
  cancelled: () => boolean,
) {
  for (const map of maps) {
    await nextFrame();
    if (cancelled()) return;
    gl.initTexture(map);
  }
}
