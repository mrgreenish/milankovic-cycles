"use client";

import {
  Component,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { createRoot, extend, type RootState } from "@react-three/fiber";
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
} from "three";

// Every three.js class the scene uses as a JSX element. The stock <Canvas>
// registers all of three.js, which puts all of it in the download; naming the
// ten we need lets the bundler drop the rest. A new element type goes here.
extend({
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  PlaneGeometry,
  Points,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
});

class SceneBoundary extends Component<{
  onError: (error: Error) => void;
  children: ReactNode;
}> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    this.props.onError(error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

const CAMERA = {
  position: [0, 7.2, 11.2] as [number, number, number],
  fov: 40,
  near: 0.1,
  far: 100,
};
const GL = {
  antialias: true,
  alpha: true,
  powerPreference: "high-performance" as const,
};

/**
 * The scene's canvas. It follows the size of its box and nothing else: the
 * scene takes no pointer events, and SceneRuntime decides when to draw.
 * Errors from inside the scene are thrown here, for the page to catch.
 */
export function StageCanvas({
  maxDpr,
  onCreated,
  children,
}: {
  maxDpr: number;
  onCreated: (state: RootState) => void;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const root = useRef<ReturnType<typeof createRoot> | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [error, setError] = useState<Error | null>(null);
  if (error) throw error;

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setSize((now) =>
        now.width === width && now.height === height ? now : { width, height },
      );
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    if (!canvas.current || size.width <= 0 || size.height <= 0) return;
    // Only the latest setup may draw: a newer one, or leaving the page, cancels this.
    let cancelled = false;
    const current = (root.current ??= createRoot(canvas.current));
    current
      .configure({
        frameloop: "never",
        dpr: [1, maxDpr],
        camera: CAMERA,
        gl: GL,
        size: { ...size, top: 0, left: 0 },
        onCreated,
      })
      .then(() => {
        if (cancelled) return;
        current.render(
          <SceneBoundary onError={setError}>{children}</SceneBoundary>,
        );
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(reason instanceof Error ? reason : new Error(String(reason)));
      });
    return () => {
      cancelled = true;
    };
  }, [size, maxDpr, onCreated, children]);

  useEffect(
    () => () => {
      root.current?.unmount();
      root.current = null;
    },
    [],
  );

  return (
    <div ref={box} style={{ position: "relative", width: "100%", height: "100%", overflow: "hidden" }}>
      <canvas ref={canvas} aria-hidden="true" style={{ display: "block" }} />
    </div>
  );
}
