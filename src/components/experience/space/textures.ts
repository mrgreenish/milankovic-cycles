"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import {
  ClampToEdgeWrapping,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RepeatWrapping,
  SRGBColorSpace,
  TextureLoader,
  type Texture,
  type WebGLRenderer,
} from "three";
import { KTX2Loader } from "three/examples/jsm/loaders/KTX2Loader.js";
import type { SceneFailure } from "../sceneFailure";
import { download } from "./download";
import {
  LIGHT_MAPS,
  textureResolution,
  type GraphicsQuality,
  type MapWidth,
} from "./quality";
import { TEXTURE_URLS } from "./textureUrls";
import { uploadMaps } from "./uploadMaps";

type TextureName = keyof typeof TEXTURE_URLS;

type TextureEntry = {
  promise: Promise<Texture>;
  refs: number;
  texture?: Texture;
};
export type SpaceTextures = {
  day: Texture;
  detail: Texture;
  night: Texture;
  clouds: Texture;
  noise: Texture;
};

const COMPRESSED_FORMATS = [
  "WEBGL_compressed_texture_astc",
  "WEBGL_compressed_texture_s3tc",
  "WEBGL_compressed_texture_etc",
  "EXT_texture_compression_bptc",
];

// Per-renderer cache: the surface and cloud shell share maps; route transitions
// and StrictMode never retain orphan GPU resources or duplicate in-flight work.
class TextureStore {
  entries = new Map<string, TextureEntry>();
  decoder?: KTX2Loader;
  image = new TextureLoader();
  constructor(readonly gl: WebGLRenderer) {}

  acquire(name: TextureName) {
    let entry = this.entries.get(name);
    if (!entry) {
      entry = { refs: 0, promise: this.load(name) };
      const current = entry;
      entry.promise.then(
        (texture) => {
          current.texture = texture;
          if (!current.refs) texture.dispose();
        },
        () => {},
      );
      this.entries.set(name, entry);
    }
    entry.refs++;
    let released = false;
    return {
      promise: entry.promise,
      release: () => {
        if (released) return;
        released = true;
        entry.refs--;
        if (!entry.refs) {
          this.entries.delete(name);
          entry.texture?.dispose();
        }
        if (!this.entries.size) {
          // Let a StrictMode remount acquire its resources before ending workers.
          setTimeout(() => {
            if (!this.entries.size) {
              this.decoder?.dispose();
              this.decoder = undefined;
            }
          }, 0);
        }
      },
    };
  }

  /** The compressed file, unpacked to a format this GPU reads. */
  async unpack(file: Blob): Promise<Texture> {
    // Three bundles the transcoder at content-hashed URLs by default.
    const decoder = (this.decoder ??= new KTX2Loader()
      .setWorkerLimit(2)
      .detectSupport(this.gl));
    const buffer = await file.arrayBuffer();
    return new Promise((resolve, reject) => decoder.parse(buffer, resolve, reject));
  }

  async decode(file: Blob): Promise<Texture> {
    const url = URL.createObjectURL(file);
    try {
      return await this.image.loadAsync(url);
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async load(name: TextureName): Promise<Texture> {
    const { ktx2, image } = TEXTURE_URLS[name];
    let texture: Texture | null = null;
    if (ktx2 && COMPRESSED_FORMATS.some((format) => this.gl.extensions.has(format))) {
      const file = await download(ktx2);
      // The larger plain image is for a file that arrived but cannot be
      // unpacked. A connection that fails would only fail on it for longer.
      texture = await this.unpack(file).catch(() => null);
    }
    texture ??= await this.decode(await download(image));
    texture.name = name;
    texture.flipY = false;
    texture.colorSpace = name.startsWith("day-")
      ? SRGBColorSpace
      : NoColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.wrapT =
      name === "flow-noise" ? RepeatWrapping : ClampToEdgeWrapping;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.anisotropy = Math.min(4, this.gl.capabilities.getMaxAnisotropy());
    texture.needsUpdate = true;
    return texture;
  }
}

const stores = new WeakMap<WebGLRenderer, TextureStore>();
function storeFor(gl: WebGLRenderer) {
  let store = stores.get(gl);
  if (!store) {
    store = new TextureStore(gl);
    stores.set(gl, store);
  }
  return store;
}

type Bundle = { textures: SpaceTextures; release: () => void };

/**
 * Loads the light Earth maps first, on every device. Once the scene is on
 * screen the camera asks for wider ones if the globe is large enough to show
 * them, and those replace the light set when all of them have arrived.
 */
export function useSpaceTextures(
  quality: GraphicsQuality,
  onFailure?: (reason: SceneFailure) => void,
) {
  const gl = useThree((state) => state.gl);
  const store = useMemo(() => storeFor(gl), [gl]);
  const [bundle, setBundle] = useState<Bundle | null>(null);
  const [error, setError] = useState(false);
  const [wanted, setWanted] = useState<MapWidth>(LIGHT_MAPS);
  const { day, detail } = textureResolution(
    quality,
    gl.capabilities.maxTextureSize,
    wanted,
  );
  const inUse = useRef(false);

  useEffect(() => {
    let cancelled = false;
    const assets = [
      store.acquire(`day-${day}`),
      store.acquire(`detail-${detail}`),
      store.acquire(`night-${detail}`),
      store.acquire(`clouds-${detail}`),
      store.acquire("flow-noise"),
    ];
    const release = () => assets.forEach((asset) => asset.release());
    const load = async () => {
      const maps = await Promise.all(assets.map((asset) => asset.promise));
      // useWarmScene uploads the first set, while the scene is still hidden.
      if (inUse.current) await uploadMaps(gl, maps, () => cancelled);
      if (cancelled) return release();
      const [day, detail, night, clouds, noise] = maps;
      setBundle({ textures: { day, detail, night, clouds, noise }, release });
    };
    load().catch(() => {
      release();
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
    };
  }, [day, detail, gl, store]);

  // Old maps remain valid until the new bundle is committed to the materials.
  useEffect(() => {
    inUse.current = bundle !== null;
    return () => bundle?.release();
  }, [bundle]);
  // Without the first set there is no scene. A later one that fails costs sharpness only.
  useEffect(() => {
    if (error && !bundle) onFailure?.("maps");
  }, [error, bundle, onFailure]);
  useEffect(() => {
    if (bundle)
      gl.domElement.setAttribute("data-texture-tier", bundle.textures.day.name);
  }, [bundle, gl]);
  return { textures: bundle?.textures ?? null, requestMaps: setWanted };
}
