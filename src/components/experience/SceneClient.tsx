"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { useFrame, type RootState } from "@react-three/fiber";
import type { Group } from "three";
import { displayEccentricity } from "@/lib/orbital/geometry";
import { PRESENT_PARAMETERS } from "@/lib/orbital/insolation";
import type {
  OrbitScale,
  OrbitalParameters,
  OrbitalVisualFocus,
} from "@/lib/orbital/types";
import type { Ui } from "@/i18n/ui";
import type { SceneFailure } from "./sceneFailure";
import type { SceneLive } from "./sceneLive";
import { CameraRig } from "./space/CameraRig";
import { ClimateInset, type InsetRect } from "./space/ClimateInset";
import { OrbitScene } from "./space/OrbitScene";
import { EarthGeometryProvider, InsetEarth } from "./space/Earth";
import {
  SceneStateProvider,
  MainSceneState,
  defaultTargets,
  useSceneFrame,
  type SceneTargets,
} from "./space/SceneState";
import {
  SceneRuntime,
  useGraphicsQuality,
  wakeScene,
} from "./space/SceneRuntime";
import { DriftingDust } from "./space/DriftingDust";
import { StageCanvas } from "./space/StageCanvas";
import { StarField } from "./space/StarField";
import { useSpaceTextures } from "./space/textures";
import { useWarmScene } from "./space/useWarmScene";
import { QUALITY, type GraphicsQuality } from "./space/quality";

export type SceneClientProps = {
  parameters: OrbitalParameters;
  scale: OrbitScale;
  focus: OrbitalVisualFocus;
  /** Land ice as a share of the ice-age peak: 0 today, 1 at the peak, below 0 for less than today. */
  ice?: number;
  /** A moment in La2004, in thousands of years from J2000; null when the orbit was set by hand. */
  timeKyr?: number | null;
  clockPlaying?: boolean;
  /** Take ice from the measured record at the scene's clock rather than from `ice`. */
  iceFollowsClock?: boolean;
  /** Paint the globe with the day's sunlight per latitude. */
  sunlight?: boolean;
  /** A second, small view of Earth from above the pole; null for none. */
  inset?: InsetRect | null;
  /** The words and numbers drawn beside the orbit. */
  labels: Ui["scene"];
  /** Where the picture centres, as a share of the canvas width. */
  stageShift?: number;
  stageShiftY?: number;
  /** Faster easing keeps the picture in step with a playing timeline. */
  rate?: number;
  live?: SceneLive;
  reducedMotion: boolean;
  motionPaused?: boolean;
  onReady?: () => void;
  onFailure?: (reason: SceneFailure) => void;
};

function prepareRenderer({ gl }: RootState) {
  gl.setClearColor(0x070a12, 0);
  gl.toneMappingExposure = 1.05;
}

/** Rotates everything about the Sun so the timeline can hold Earth in place. */
function World({ children }: { children: ReactNode }) {
  const frame = useSceneFrame();
  const group = useRef<Group>(null);
  useFrame(() => {
    if (group.current) group.current.rotation.y = frame.yaw;
  });
  return <group ref={group}>{children}</group>;
}

function writeTarget(
  targets: { current: SceneTargets },
  hero: number,
  timeKyr: number | null,
) {
  targets.current.heroProgress = hero;
  targets.current.timeKyr = timeKyr;
}

function SceneContents({
  targets,
  pageTime,
  inset,
  labels,
  live,
  onAssetsReady,
  onFailure,
}: {
  targets: RefObject<SceneTargets>;
  pageTime: RefObject<number | null>;
  inset: InsetRect | null;
  labels: Ui["scene"];
  live?: SceneLive;
  onAssetsReady: (ready: boolean) => void;
  onFailure?: (reason: SceneFailure) => void;
}) {
  const quality = useGraphicsQuality();
  const { textures, requestMaps } = useSpaceTextures(quality, onFailure);
  const warm = useWarmScene(textures);
  useEffect(() => {
    if (warm) onAssetsReady(true);
  }, [warm, onAssetsReady]);

  useFrame(() => {
    // A dragged clock reaches the scene at once; otherwise it follows the page.
    writeTarget(
      targets,
      live?.current.hero ?? 0,
      live?.current.scrub ?? pageTime.current,
    );
  }, -4);

  return (
    <SceneStateProvider targets={targets}>
      <StarField noise={textures?.noise ?? null} />
      <DriftingDust />
      <EarthGeometryProvider>
        <MainSceneState>
          <CameraRig live={live} onMapWidth={warm ? requestMaps : undefined} />
          {textures ? (
            // Mounted but not drawn until its shaders are ready.
            <group visible={warm}>
              <World>
                <OrbitScene textures={textures} labels={labels} />
              </World>
            </group>
          ) : null}
        </MainSceneState>
        {textures && warm && inset ? <InsetEarth textures={textures} /> : null}
      </EarthGeometryProvider>
      <ClimateInset rect={inset} />
    </SceneStateProvider>
  );
}

export default function SceneClient({
  parameters,
  scale,
  focus,
  ice = 0,
  timeKyr = null,
  clockPlaying = false,
  iceFollowsClock = false,
  sunlight = false,
  inset = null,
  labels,
  stageShift = 0,
  stageShiftY = 0,
  rate = 7,
  live,
  motionPaused = false,
  onReady,
  onFailure,
}: SceneClientProps) {
  const [assetsReady, setAssetsReady] = useState(false);
  const [quality, setQuality] = useState<GraphicsQuality>("medium");
  const activity = useMemo(() => ({ current: 0 }), []);
  const targets = useRef<SceneTargets>({ ...defaultTargets });
  const pageTime = useRef<number | null>(timeKyr);
  useEffect(() => {
    pageTime.current = timeKyr;
    Object.assign(targets.current, {
      focus,
      eccentricity: displayEccentricity(parameters.eccentricity, scale),
      presentEccentricity: displayEccentricity(
        PRESENT_PARAMETERS.eccentricity,
        scale,
      ),
      trueEccentricity: parameters.eccentricity,
      obliquityDeg: parameters.obliquityDeg,
      perihelionDeg: parameters.earthPerihelionLongitudeDeg,
      ice: Math.min(1.1, Math.max(-0.25, ice)),
      timeKyr: live?.current.scrub ?? timeKyr,
      clockPlaying,
      scale,
      iceFollowsClock,
      sunlight,
      stageShift,
      stageShiftY,
      rate,
    } satisfies Partial<SceneTargets>);
    // Wake immediately, including while paused, without reconfiguring Canvas.
    wakeScene(activity, 1800);
  });

  // Changing an orbit only writes the shared targets. Reconfiguring Canvas on
  // every clock tick also notifies all of Drei's Html roots through the R3F
  // size store. Keep that work for actual layout, quality and lifecycle changes.
  return useMemo(() => (
    <StageCanvas maxDpr={QUALITY[quality].dpr} onCreated={prepareRenderer}>
      <SceneRuntime
        ready={assetsReady}
        motionPaused={motionPaused}
        onReady={onReady}
        onFailure={onFailure}
        quality={quality}
        onQualityChange={setQuality}
        activity={activity}
        live={live}
      >
        <SceneContents
          targets={targets}
          pageTime={pageTime}
          inset={inset}
          labels={labels}
          live={live}
          onAssetsReady={setAssetsReady}
          onFailure={onFailure}
        />
      </SceneRuntime>
    </StageCanvas>
  ), [quality, assetsReady, motionPaused, onReady, onFailure, activity, inset, labels, live]);
}
