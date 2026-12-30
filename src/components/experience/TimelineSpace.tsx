"use client";

import { fill, num } from "@/i18n/format";
import { useUi } from "@/i18n/LocaleProvider";

/** The rows of the chart, from top to bottom, with their heights in pixels. */
export const TIMELINE_ROWS = [
  { id: "eccentricity", height: 24 },
  { id: "tilt", height: 24 },
  { id: "summer", height: 28 },
  { id: "sunlight", height: 64 },
  { id: "ice", height: 40 },
] as const;

const PLOT_HEIGHT = TIMELINE_ROWS.reduce((sum, row) => sum + row.height, 0);

/**
 * Keeps the clock's place in the chapter while its data loads. It is made of
 * the clock's own parts, so it wraps to the same height in every language and
 * a link to the chapter below lands where it should.
 */
export function TimelineSpace() {
  const ui = useUi();
  const text = ui.timeline;
  return (
    <div className="timeline timeline--space" data-variant="inline">
      <div className="timeline__bar">
        <span className="play-button">
          <span>▷</span>
          {text.play}
        </span>
        <p className="timeline__now">
          <strong>{text.today}</strong>
          <span>
            {fill(text.reading, { value: 478 })}
            {` · ${fill(ui.stage.tempSame, { n: num(ui, 0, 1) })} · ${fill(text.iceAt, { percent: 0 })}`}
          </span>
        </p>
        <div className="timeline__moments">
          {text.moments.map((moment) => (
            <button type="button" key={moment}>
              {moment}
            </button>
          ))}
        </div>
      </div>
      <div className="timeline__chart">
        <div style={{ height: PLOT_HEIGHT }} />
        <div className="timeline__axis" />
      </div>
    </div>
  );
}
