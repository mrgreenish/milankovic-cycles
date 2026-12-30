"use client";

import dynamic from "next/dynamic";
import {
  Component,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { track } from "@vercel/analytics";
import { fill, num } from "@/i18n/format";
import { useUi } from "@/i18n/LocaleProvider";
import type { Ui } from "@/i18n/ui";
import { iceCaption, temperatureCaption } from "@/lib/orbital/climate";
import { formatSunlightDelta, sunlightTrend } from "@/lib/orbital/controls";
import { seasonOfClosestApproach } from "@/lib/orbital/geometry";
import { calculateSummerInsolation } from "@/lib/orbital/insolation";
import {
  SUNLIGHT_GAUGE_MAX_WM2,
  SUNLIGHT_GAUGE_MIN_WM2,
  SUNLIGHT_GRADIENT_CSS,
  SUNLIGHT_MAP_MAX_WM2,
  sunlightLegendPosition,
} from "@/lib/orbital/sunlightMap";
import type {
  OrbitScale,
  OrbitalParameters,
  OrbitalVisualFocus,
} from "@/lib/orbital/types";
import { GLOBE_POSTER } from "./globePoster.generated";
import { OrbitalPoster } from "./OrbitalPoster";
import type { SceneFailure } from "./sceneFailure";
import { touchLive, writeLive, type SceneLive } from "./sceneLive";
import type { InsetRect } from "./space/ClimateInset";
import { useMediaQuery } from "./useMediaQuery";

const SceneClient = dynamic(() => import("./SceneClient"), {
  ssr: false,
  loading: () => null,
});

class SceneErrorBoundary extends Component<
  {
    children: ReactNode;
    fallback: ReactNode;
    onFailure: (reason: SceneFailure) => void;
  },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error) {
    this.props.onFailure(error.name === "ChunkLoadError" ? "code" : "webgl");
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

/**
 * A rendered frame of the title globe, shown while the 3D scene loads. It is
 * sized and placed like the live Earth, so the scene fades in over it unseen.
 */
function GlobePoster() {
  return (
    <div className="scene-viewport__globe" aria-hidden="true">
      <div
        className="globe-poster"
        style={{ "--globe-ratio": GLOBE_POSTER.ratio } as CSSProperties}
      >
        {/* A fixed, pre-sized sprite: the image optimizer would add nothing. */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={GLOBE_POSTER.src}
          srcSet={GLOBE_POSTER.srcSet}
          sizes="(max-width: 980px) 64vw, 66vh"
          width={1000}
          height={1000}
          alt=""
          decoding="async"
          fetchPriority="high"
        />
      </div>
    </div>
  );
}

/** What the climate globe reports: ice against its ice-age peak, and temperature. */
export type ClimateGlobe = { iceShare: number; deltaTempC: number } | null;

const COLD = [133, 199, 242];
const NEUTRAL = [240, 230, 210];
const WARM = [240, 138, 75];

/** Cream at today's temperature, ice blue when colder, amber when warmer. */
function temperatureColor(deltaTempC: number) {
  const [target, share] =
    deltaTempC < 0
      ? [COLD, Math.min(1, -deltaTempC / 5)]
      : [WARM, Math.min(1, deltaTempC / 0.7)];
  const mix = NEUTRAL.map((value, index) =>
    Math.round(value + (target[index] - value) * share),
  );
  return `rgb(${mix.join(" ")})`;
}

/** Size and place of the climate globe for the stage it sits in, or null if there is no room. */
function insetFor(
  variant: "tour" | "lab",
  width: number,
  height: number,
): InsetRect | null {
  if (width < 300 || height < 170) return null;
  if (variant === "tour")
    return { size: Math.round(Math.min(250, Math.max(150, width * 0.17))), right: 72, top: 92 };
  return width >= 520
    ? { size: Math.round(Math.min(210, width * 0.3)), right: 14, top: 14 }
    : { size: 88, right: 8, top: 8 };
}

export type StageDrag = {
  hint: string;
  /** Receives each horizontal drag step as a share of the stage width. */
  onDelta: (fraction: number) => void;
} | null;

const gaugePosition = (wm2: number) =>
  Math.min(
    100,
    Math.max(
      0,
      ((wm2 - SUNLIGHT_GAUGE_MIN_WM2) /
        (SUNLIGHT_GAUGE_MAX_WM2 - SUNLIGHT_GAUGE_MIN_WM2)) *
        100,
    ),
  );

/** The views where the orbit is set by hand, and the sunlight map can show. */
const SUNLIGHT_FOCUSES: readonly OrbitalVisualFocus[] = [
  "shape",
  "tilt",
  "direction",
  "combined",
];
const LEGEND_TICKS = [0, SUNLIGHT_MAP_MAX_WM2 / 2, SUNLIGHT_MAP_MAX_WM2];

/** What the globe's colours mean while the sunlight map is on. */
function SunlightLegend({
  visible,
  wm2,
  ui,
}: {
  visible: boolean;
  /** Midsummer sunlight at 65°N, marked on the scale; null where Earth is not held at midsummer. */
  wm2: number | null;
  ui: Ui;
}) {
  return (
    <div
      className="sunlight-legend"
      data-visible={visible ? "true" : "false"}
      aria-hidden="true"
    >
      <p className="sunlight-legend__title">{ui.stage.sunlightLegend}</p>
      <div
        className="sunlight-legend__bar"
        style={{ background: SUNLIGHT_GRADIENT_CSS }}
      >
        {wm2 === null ? null : (
          <span
            className="sunlight-legend__mark"
            style={{ left: `${sunlightLegendPosition(wm2)}%` }}
          >
            <b>65°N</b>
          </span>
        )}
      </div>
      <div className="sunlight-legend__scale">
        {LEGEND_TICKS.map((tick, index) => (
          <span key={tick}>
            {tick}
            {index === LEGEND_TICKS.length - 1 ? " W/m²" : ""}
          </span>
        ))}
      </div>
    </div>
  );
}

function SunlightHud({
  parameters,
  focus,
  ui,
}: {
  parameters: OrbitalParameters;
  focus: OrbitalVisualFocus;
  ui: Ui;
}) {
  const reading = calculateSummerInsolation(parameters);
  const today = calculateSummerInsolation({
    ...parameters,
    eccentricity: 0.016702362,
    obliquityDeg: 23.439291,
    earthPerihelionLongitudeDeg: 102.917945,
  });
  const style = {
    "--hud-current": `${gaugePosition(reading.dailyMeanTopOfAtmosphereWm2)}%`,
    "--hud-today": `${gaugePosition(today.dailyMeanTopOfAtmosphereWm2)}%`,
  } as CSSProperties;
  return (
    <div
      className="scene-guide"
      data-focus={focus}
      data-hidden={focus === "hero" ? "true" : "false"}
      style={style}
      aria-hidden="true"
    >
      <p className="scene-guide__label">{ui.stage.hudLabel}</p>
      <p className="scene-guide__value">
        <strong>{Math.round(reading.dailyMeanTopOfAtmosphereWm2)}</strong>
        <span>W/m²</span>
        <em data-trend={sunlightTrend(reading.deltaFromPresentWm2)}>
          {formatSunlightDelta(reading.deltaFromPresentWm2, ui)}
        </em>
      </p>
      <div className="scene-guide__track">
        <span className="scene-guide__today-marker" />
        <span className="scene-guide__current-marker" />
      </div>
      <div className="scene-guide__labels">
        <span>{ui.stage.weaker}</span>
        <span>{ui.stage.stronger}</span>
      </div>
    </div>
  );
}

function describeView(
  focus: OrbitalVisualFocus,
  parameters: OrbitalParameters,
  wm2: number,
  ui: Ui,
) {
  const text = ui.stage;
  switch (focus) {
    case "shape":
      return fill(text.viewShape, {
        value: num(ui, parameters.eccentricity, 4),
      });
    case "tilt":
      return fill(text.viewTilt, {
        value: num(ui, parameters.obliquityDeg, 2),
      });
    case "direction":
      return fill(text.viewDirection, {
        season: seasonOfClosestApproach(parameters, ui).toLowerCase(),
      });
    case "idea":
      return text.viewIdea;
    default:
      return fill(text.viewCombined, { value: Math.round(wm2) });
  }
}

/** Where the picture's centre sits when text takes the left of a wide screen. */
function useStageShift(enabled: boolean) {
  const [shift, setShift] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let frame = 0;
    const measure = () => {
      const column = document.querySelector<HTMLElement>(".story-column");
      const wide = window.matchMedia("(min-width: 981px)").matches;
      if (!column || !wide) return setShift(0);
      // Centre the picture between the text and the chapter rail.
      const edge = column.getBoundingClientRect().right + 32;
      setShift(Math.min(0.3, Math.max(0, (edge - 72) / (2 * window.innerWidth))));
    };
    const schedule = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(measure);
    };
    schedule();
    window.addEventListener("resize", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", schedule);
    };
  }, [enabled]);
  return shift;
}

export function Stage({
  variant,
  focus,
  parameters,
  scale,
  ice,
  reducedMotion,
  live,
  rate = 7,
  drag = null,
  onScale,
  timeKyr = null,
  clockPlaying = false,
  iceFollowsClock = false,
  sunlight = false,
  globe = null,
  children,
}: {
  variant: "tour" | "lab";
  focus: OrbitalVisualFocus;
  parameters: OrbitalParameters;
  scale: OrbitScale;
  ice: number;
  reducedMotion: boolean;
  live: SceneLive;
  rate?: number;
  drag?: StageDrag;
  onScale?: (scale: OrbitScale) => void;
  /** The moment shown, so the scene can step through time smoothly; null for a hand-set orbit. */
  timeKyr?: number | null;
  clockPlaying?: boolean;
  iceFollowsClock?: boolean;
  /** True while the visitor moves an orbit control: the globe shows the sunlight map. */
  sunlight?: boolean;
  /** When set, a second small view of Earth from above the pole shows ice and temperature. */
  globe?: ClimateGlobe;
  children?: ReactNode;
}) {
  const ui = useUi();
  const stageRef = useRef<HTMLDivElement>(null);
  const pointerBounds = useRef<DOMRect | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const element = stageRef.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      pointerBounds.current = null;
      setBox({
        width: Math.round(entry.contentRect.width),
        height: Math.round(entry.contentRect.height),
      });
    });
    observer.observe(element);
    const invalidateBounds = () => {
      pointerBounds.current = null;
    };
    // A sticky stage can move on scroll without changing size. Capture also
    // catches scrolls in containing elements, and the next pointer event measures once.
    window.addEventListener("scroll", invalidateBounds, {
      passive: true,
      capture: true,
    });
    window.addEventListener("resize", invalidateBounds);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", invalidateBounds, true);
      window.removeEventListener("resize", invalidateBounds);
    };
  }, []);
  const hasGlobe = globe !== null;
  const inset = useMemo(
    () => (hasGlobe ? insetFor(variant, box.width, box.height) : null),
    [hasGlobe, variant, box.width, box.height],
  );
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState<SceneFailure | null>(null);
  const [motionPaused, setMotionPaused] = useState(false);
  // The sunlight map shows while a control moves. This keeps it on.
  const [sunlightPinned, setSunlightPinned] = useState(false);
  const [dragging, setDragging] = useState(false);
  const dragFrom = useRef<number | null>(null);
  const shift = useStageShift(variant === "tour");
  // The clock's chart takes the lower part of a wide stage, so the picture rises.
  // On a phone the readout and chapter bar cover the top, so the picture drops.
  const compact = useMediaQuery("(max-width: 980px)");
  const shiftY =
    focus === "timeline" && shift > 0
      ? -0.15
      : variant === "tour" && compact && focus !== "hero"
        ? 0.1
        : // The climate globe takes the top corner of the lab's stage.
          variant === "lab" && inset && inset.size > 100
          ? 0.1
          : 0;
  useEffect(() => {
    // A motion-preference change destroys the Canvas; its old readiness must not
    // hide the poster while a fresh renderer and texture bundle are starting.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (reducedMotion) setReady(false);
  }, [reducedMotion]);

  const reading = calculateSummerInsolation(parameters);
  const sceneLive = ready && !failed && !reducedMotion;
  const sunlightView = SUNLIGHT_FOCUSES.includes(focus);
  const sunlightOn = sunlight || sunlightPinned;
  const poster = (
    <OrbitalPoster
      parameters={parameters}
      scale={scale}
      focus={focus}
      labels={ui.scene}
      decimal={ui.decimal}
    />
  );
  const handleFailure = useCallback((reason: SceneFailure) => {
    setFailed(reason);
    // A device that cannot draw the scene and a line that never delivered it
    // look the same on the page, but call for different fixes.
    if (reason === "webgl") track("webgl_fallback");
    else track("scene_download_failed", { part: reason });
  }, []);
  const handleReady = useCallback(() => setReady(true), []);
  // Maps that never arrived may still come once the connection is back.
  useEffect(() => {
    if (failed !== "maps") return;
    const retry = () => setFailed(null);
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [failed]);

  const move = (event: PointerEvent<HTMLDivElement>) => {
    const box = (pointerBounds.current ??=
      event.currentTarget.getBoundingClientRect());
    if (!box.width || !box.height) return;
    writeLive(live, {
      x: ((event.clientX - box.left) / box.width) * 2 - 1,
      y: ((event.clientY - box.top) / box.height) * 2 - 1,
    });
    touchLive(live);
    if (dragFrom.current === null || !drag) return;
    const step = event.clientX - dragFrom.current;
    dragFrom.current = event.clientX;
    drag.onDelta(step / box.width);
  };
  const endDrag = () => {
    dragFrom.current = null;
    setDragging(false);
  };

  return (
    <div
      ref={stageRef}
      className={`stage stage--${variant}`}
      data-focus={focus}
      data-hero={focus === "hero" ? "true" : "false"}
    >
      <div
        className="scene-viewport"
        role="img"
        aria-label={describeView(
          focus,
          parameters,
          reading.dailyMeanTopOfAtmosphereWm2,
          ui,
        )}
        data-ready={ready && !failed && !reducedMotion ? "true" : "false"}
      >
        {variant === "tour" && (focus === "hero" || focus === "idea") ? (
          <GlobePoster />
        ) : (
          <div className="scene-viewport__poster">{poster}</div>
        )}
        {!failed && !reducedMotion ? (
          <SceneErrorBoundary fallback={poster} onFailure={handleFailure}>
            <div className="scene-viewport__canvas">
              <SceneClient
                parameters={parameters}
                scale={scale}
                focus={focus}
                ice={ice}
                timeKyr={timeKyr}
                clockPlaying={clockPlaying}
                iceFollowsClock={iceFollowsClock}
                sunlight={sunlightOn}
                inset={inset}
                labels={ui.scene}
                stageShift={shift}
                stageShiftY={shiftY}
                rate={rate}
                live={live}
                reducedMotion={reducedMotion}
                motionPaused={motionPaused}
                onReady={handleReady}
                onFailure={handleFailure}
              />
            </div>
          </SceneErrorBoundary>
        ) : null}
      </div>
      <div
        className="stage__drag"
        data-active={drag ? "true" : "false"}
        data-dragging={dragging ? "true" : "false"}
        onPointerEnter={(event) => {
          pointerBounds.current = event.currentTarget.getBoundingClientRect();
        }}
        onPointerDown={(event) => {
          if (!drag || event.button !== 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          dragFrom.current = event.clientX;
          setDragging(true);
        }}
        onPointerMove={move}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onPointerLeave={() => {
          pointerBounds.current = null;
          writeLive(live, { x: 0, y: 0 });
          touchLive(live);
        }}
      />
      <SunlightHud parameters={parameters} focus={focus} ui={ui} />
      <SunlightLegend
        visible={sceneLive && sunlightView && sunlightOn}
        // In the shape view Earth travels round the year, so no single value holds.
        wm2={focus === "shape" ? null : reading.dailyMeanTopOfAtmosphereWm2}
        ui={ui}
      />
      {inset && globe && ready && !failed && !reducedMotion ? (
        <div
          className="climate-globe"
          style={
            {
              top: inset.top,
              right: inset.right,
              width: inset.size,
              "--temp-color": temperatureColor(globe.deltaTempC),
            } as CSSProperties
          }
          aria-hidden="true"
        >
          <span
            className="climate-globe__ring"
            style={{ height: inset.size }}
          />
          <p className="climate-globe__caption">
            <strong>{temperatureCaption(globe.deltaTempC, ui)}</strong>
            <span>{iceCaption(globe.iceShare, ui)}</span>
          </p>
        </div>
      ) : null}
      <div className="stage__toolbar">
        {drag ? (
          <span className="stage__hint" aria-hidden="true">
            {drag.hint}
          </span>
        ) : null}
        {onScale && focus === "shape" ? (
          <div className="segmented-control" role="group" aria-label={ui.stage.orbitDrawing}>
            <button
              type="button"
              aria-pressed={scale === "5x"}
              onClick={() => onScale("5x")}
            >
              {ui.stage.stretched}
            </button>
            <button
              type="button"
              aria-pressed={scale === "actual"}
              onClick={() => onScale("actual")}
            >
              {ui.stage.trueShape}
            </button>
          </div>
        ) : null}
        {sceneLive && sunlightView ? (
          <button
            type="button"
            className="motion-button sunlight-button"
            aria-pressed={sunlightPinned}
            onClick={() => {
              setSunlightPinned((pinned) => !pinned);
              touchLive(live);
            }}
          >
            <span aria-hidden="true">☼</span>
            <span className="sunlight-button__label">{ui.stage.sunlightMap}</span>
          </button>
        ) : null}
        <button
          type="button"
          className="motion-button"
          aria-pressed={motionPaused || reducedMotion}
          disabled={reducedMotion || failed !== null}
          onClick={() => setMotionPaused((paused) => !paused)}
        >
          <span aria-hidden="true">
            {motionPaused || reducedMotion ? "▷" : "Ⅱ"}
          </span>
          {reducedMotion
            ? ui.stage.reducedMotion
            : failed
              ? ui.stage.staticDiagram
              : motionPaused
                ? ui.stage.resume
                : ui.stage.pause}
        </button>
      </div>
      {children}
    </div>
  );
}
