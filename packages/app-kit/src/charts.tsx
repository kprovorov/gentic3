import { barChart, FixedScaleAxis, getBounds, lineChart, pieChart } from "chartist";
import {
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import css from "./charts.css?inline";
import { addStyles, useLocale } from "./internal.ts";

// Charts Gentic Apps import as `gentic/charts`. Chartist draws SVG whose colors are the theme's CSS
// variables, so a theme change needs no redraw. What it leaves out is here: fitting labels to a
// narrow app, reading values by pointer, keyboard and screen reader, and the legend.
const THEME_COLORS = 6;
const SERIES_CLASSES = 36;
const seriesVariable = (index: number) => `--gentic-series-${index}`;
const seriesClass = (index: number) => `gentic-series-${index % SERIES_CLASSES}`;
/** Past the theme's colors, the same ones again in a second shade, so neighbors stay apart. */
const themeColor = (index: number) => {
  const color = `var(--chart-${(index % THEME_COLORS) + 1})`;
  return Math.floor(index / THEME_COLORS) % 2 === 0
    ? color
    : `color-mix(in oklab, ${color} 55%, var(--foreground))`;
};

addStyles(
  css +
    Array.from(
      { length: SERIES_CLASSES },
      (_, index) =>
        `@layer gentic{.${seriesClass(index)}{--gentic-series:var(${seriesVariable(index)},${themeColor(index)})}}`,
    ).join(""),
);

type Row = Readonly<Record<string, unknown>>;

export interface ChartSeries {
  /** The field of each row that holds this series' number. */
  readonly key: string;
  readonly label?: string;
  /** Any CSS color, instead of the theme's next chart color. */
  readonly color?: string;
}

export interface ChartProps {
  /** Names the chart for a screen reader. */
  readonly label: string;
  /** One row per point along the bottom, such as `{ month: "Jan", spent: 420 }`. */
  readonly data: ReadonlyArray<Row>;
  /** The field of each row that names it. */
  readonly x: string;
  /** The field, or fields, to draw. */
  readonly y: string | ReadonlyArray<string | ChartSeries>;
  /** Writes a value, such as with `Intl.NumberFormat`. */
  readonly format?: (value: number) => string;
  /** In pixels. */
  readonly height?: number;
}

type Format = (value: number) => string;

const useFormat = (format: Format | undefined): Format => {
  const locale = useLocale();
  return format ?? ((value) => value.toLocaleString(locale));
};

/** Apps are not type-checked, so a value can be anything. */
const readValue = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const writeValue = (value: number | null | undefined, format: Format) =>
  value === null || value === undefined ? "–" : format(value);

const colorOverrides = (colors: ReadonlyArray<string | undefined>) =>
  Object.fromEntries(
    colors
      .slice(0, SERIES_CLASSES)
      .flatMap((color, index) =>
        color === undefined ? [] : [[seriesVariable(index), color] as const],
      ),
  ) as CSSProperties;

/** The width to draw in, and the size and font of its text, all of which can change live. */
function useFrame() {
  const ref = useRef<HTMLDivElement>(null);
  const remRef = useRef<HTMLSpanElement>(null);
  const [frame, setFrame] = useState({ width: 0, rem: 16, font: "sans-serif" });
  // oxlint-disable-next-line gentic/no-unreasoned-state-sync -- follows sizes only the browser knows
  useLayoutEffect(() => {
    const element = ref.current;
    const rem = remRef.current;
    if (element === null || rem === null) return;
    const measure = () =>
      setFrame({
        width: element.clientWidth,
        rem: rem.getBoundingClientRect().width,
        font: getComputedStyle(element).fontFamily,
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(rem);
    return () => observer.disconnect();
  }, []);
  return [ref, remRef, frame] as const;
}

const canvas = document.createElement("canvas").getContext("2d");
/** Room for the wider digits the labels use, and for a font that is still loading. */
const TEXT_SLACK = 1.08;
const textWidth = (text: string, font: string) => {
  if (canvas === null) return 0;
  canvas.font = font;
  return canvas.measureText(text).width * TEXT_SLACK;
};
const widest = (texts: ReadonlyArray<string>, font: string) =>
  Math.max(0, ...texts.map((text) => textWidth(text, font)));

/** The start of `text` that fits in `width`. Its full form is in the tooltip and the table. */
const shorten = (text: string, width: number, font: string) => {
  if (textWidth(text, font) <= width) return text;
  const characters = Array.from(text);
  while (characters.length > 1 && textWidth(`${characters.join("")}…`, font) > width) {
    characters.pop();
  }
  return `${characters.join("").trimEnd()}…`;
};

/** Round values from below `low` to above `high`. Counted from zero, so zero is always one. */
const ticksBetween = (low: number, high: number, height: number) => {
  const { step } = getBounds(height, { low, high }, TICK_SPACE);
  const first = Math.floor(low / step);
  const last = Math.ceil(high / step);
  const at = (index: number) => Number((index * step).toPrecision(12));
  return {
    low: at(first),
    high: at(last),
    ticks: Array.from({ length: last - first + 1 }, (_, index) => at(first + index)),
  };
};

/** Draws once. Its `key` holds everything the picture depends on, so a change draws a new one. */
function Marks({ draw }: { readonly draw: (element: HTMLElement) => { destroy: () => void } }) {
  const ref = useRef<HTMLDivElement>(null);
  const onDraw = useEffectEvent(draw);
  // oxlint-disable-next-line gentic/no-unreasoned-state-sync -- Chartist draws into the DOM itself
  useLayoutEffect(() => {
    if (ref.current === null) return;
    const chart = onDraw(ref.current);
    return () => chart.destroy();
  }, []);
  return <div ref={ref} aria-hidden="true" />;
}

const Swatch = () => <span className="gentic-chart-swatch" aria-hidden="true" />;

const TOP = 14;
const RIGHT = 4;
const LABEL_HEIGHT = 24;
const TICK_SPACE = 36;
/** Chartist leaves this between a value label and the plot. */
const VALUE_LABEL_GAP = 10;
/** Between two names along the bottom. */
const NAME_GAP = 8;

function AxisChart({
  kind,
  label,
  data,
  x,
  y,
  format: givenFormat,
  height = 220,
}: ChartProps & { readonly kind: "line" | "bar" }) {
  const format = useFormat(givenFormat);
  const [frame, remProbe, { width, rem, font: family }] = useFrame();
  const [active, setActive] = useState<number>();
  const series = (typeof y === "string" ? [y] : y).map((entry) =>
    typeof entry === "string"
      ? { key: entry, label: entry, color: undefined }
      : { key: entry.key, label: entry.label ?? entry.key, color: entry.color },
  );
  const names = data.map((row) => String(row[x] ?? ""));
  const values = series.map(({ key }) => data.map((row) => readValue(row[key])));
  const count = data.length;
  const present = values.flat().filter((value) => value !== null);
  const low = Math.min(0, ...present);
  const high = Math.max(0, ...present);
  const scale = ticksBetween(low, low === high ? 1 : high, height - TOP - LABEL_HEIGHT);
  const tickLabels = scale.ticks.map(format);

  // A line runs edge to edge, with its points on the edges; a bar stands in the middle of its step.
  const line = kind === "line";
  const font = `${rem * 0.75}px ${family}`;
  const nameWidth = Math.min(widest(names, font), rem * 6, width / 3);
  const valueWidth = widest(tickLabels, font) + VALUE_LABEL_GAP;
  // How far the first and last names reach past the plot.
  const overhang = (nameWidth - (line ? 0 : (width - valueWidth - RIGHT) / Math.max(1, count))) / 2;
  const left = Math.max(valueWidth, overhang);
  const right = Math.max(RIGHT, overhang);
  const plotWidth = Math.max(0, width - left - right);
  const step = plotWidth / Math.max(1, line ? count - 1 : count);
  const barWidth = Math.max(1, Math.min(32, (step * 0.7) / Math.max(1, series.length)));
  const everyNth = step === 0 ? 1 : Math.max(1, Math.ceil((nameWidth + NAME_GAP) / step));

  const draw = (element: HTMLElement) => {
    const chart = line ? lineChart : barChart;
    return chart(
      element,
      {
        labels: names,
        series: values.map((numbers, index) => ({ className: seriesClass(index), data: numbers })),
      },
      {
        width,
        height,
        chartPadding: { top: TOP, right, bottom: 0, left: 0 },
        axisX: {
          offset: LABEL_HEIGHT,
          showGrid: false,
          labelTransform: (name, index) =>
            index % everyNth === 0 ? shorten(String(name), nameWidth, font) : null,
        },
        axisY: {
          offset: left,
          type: FixedScaleAxis,
          ...scale,
          labelTransform: (value) => format(Number(value)),
        },
        ...(line ? { lineSmooth: false, fullWidth: true } : { seriesBarDistance: barWidth + 2 }),
      },
    );
  };

  const shown = active !== undefined && active < count ? active : undefined;
  const reading = (index: number) =>
    `${names[index]}: ${series
      .map((entry, at) => `${entry.label} ${writeValue(values[at]?.[index], format)}`)
      .join(", ")}`;
  const onPointer = (event: PointerEvent<HTMLDivElement>) => {
    const from = event.clientX - event.currentTarget.getBoundingClientRect().left - left;
    if (step === 0) return;
    const index = line ? Math.round(from / step) : Math.floor(from / step);
    setActive(Math.min(count - 1, Math.max(0, index)));
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const from = shown ?? 0;
    const next = {
      ArrowLeft: from - 1,
      ArrowDown: from - 1,
      ArrowRight: from + 1,
      ArrowUp: from + 1,
      Home: 0,
      End: count - 1,
    }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    setActive(Math.min(count - 1, Math.max(0, next)));
  };

  const cursor = left + step * ((shown ?? 0) + (line ? 0 : 0.5));
  return (
    <figure
      className="gentic-chart"
      style={
        {
          ...colorOverrides(series.map(({ color }) => color)),
          "--gentic-bar-width": `${barWidth}px`,
        } as CSSProperties
      }
    >
      <div
        ref={frame}
        className="gentic-chart-plot"
        style={{ height }}
        {...(count === 0
          ? { role: "img", "aria-label": label }
          : {
              // The arrow keys move a reading along the chart, as a pointer does.
              role: "slider",
              tabIndex: 0,
              "aria-label": label,
              "aria-valuemin": 1,
              "aria-valuemax": count,
              "aria-valuenow": (shown ?? 0) + 1,
              "aria-valuetext": reading(shown ?? 0),
              onKeyDown,
              onFocus: () => setActive((current) => current ?? 0),
              onBlur: () => setActive(undefined),
              onPointerMove: onPointer,
              onPointerDown: onPointer,
              onPointerLeave: () => setActive(undefined),
            })}
      >
        <span ref={remProbe} className="gentic-chart-rem" />
        {width === 0 ? null : (
          <Marks
            key={JSON.stringify([names, values, tickLabels, width, height, font])}
            draw={draw}
          />
        )}
        {shown === undefined ? null : (
          <>
            <div
              className="gentic-chart-cursor"
              style={{ left: cursor, height: height - LABEL_HEIGHT }}
            />
            <div
              className="gentic-chart-tooltip"
              aria-hidden="true"
              style={cursor > width / 2 ? { right: width - cursor + 8 } : { left: cursor + 8 }}
            >
              <strong>{names[shown]}</strong>
              {series.map((entry, index) => (
                <LegendRow key={entry.key} index={index} label={entry.label}>
                  {writeValue(values[index]?.[shown], format)}
                </LegendRow>
              ))}
            </div>
          </>
        )}
      </div>
      {series.length < 2 ? null : (
        <ul className="gentic-chart-legend" aria-hidden="true">
          {series.map((entry, index) => (
            <li key={entry.key} className={seriesClass(index)}>
              <Swatch />
              {entry.label}
            </li>
          ))}
        </ul>
      )}
      {/* A table ignores the size that hides it, so its wrapper hides it. */}
      <div className="gentic-visually-hidden">
        <table>
          <caption>{label}</caption>
          <thead>
            <tr>
              <th scope="col">{x}</th>
              {series.map((entry) => (
                <th key={entry.key} scope="col">
                  {entry.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {names.map((name, row) => (
              // oxlint-disable-next-line react/no-array-index-key -- names may repeat; rows hold no state
              <tr key={row}>
                <th scope="row">{name}</th>
                {series.map((entry, index) => (
                  <td key={entry.key}>{writeValue(values[index]?.[row], format)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function LegendRow({
  index,
  label,
  children,
}: {
  readonly index: number;
  readonly label: string;
  readonly children: ReactNode;
}) {
  return (
    <div className={`gentic-chart-reading ${seriesClass(index)}`}>
      <Swatch />
      <span>{label}</span>
      <span className="gentic-chart-value">{children}</span>
    </div>
  );
}

export function LineChart(props: ChartProps) {
  return <AxisChart kind="line" {...props} />;
}

export function BarChart(props: ChartProps) {
  return <AxisChart kind="bar" {...props} />;
}

const DONUT_WIDTH = 24;

/** Parts of a whole. The legend beside it lists each part's value. */
export function DonutChart({
  label,
  data,
  format: givenFormat,
  size = 160,
}: {
  /** Names the chart for a screen reader. */
  readonly label: string;
  readonly data: ReadonlyArray<{
    readonly label: string;
    readonly value: number;
    readonly color?: string;
  }>;
  readonly format?: (value: number) => string;
  /** In pixels. */
  readonly size?: number;
}) {
  const format = useFormat(givenFormat);
  const values = data.map(({ value }) => readValue(value));
  return (
    <figure
      className="gentic-chart"
      data-kind="donut"
      style={colorOverrides(data.map(({ color }) => color))}
      aria-label={label}
    >
      <div className="gentic-chart-plot" style={{ width: size, height: size }}>
        {values.some((value) => value !== null && value > 0) ? (
          <Marks
            key={JSON.stringify([values, size])}
            draw={(element) =>
              pieChart(
                element,
                {
                  series: values.map((value, index) => ({
                    value: Math.max(0, value ?? 0),
                    className: seriesClass(index),
                  })),
                },
                {
                  donut: true,
                  donutWidth: DONUT_WIDTH,
                  showLabel: false,
                  ignoreEmptyValues: true,
                  chartPadding: 0,
                  width: size,
                  height: size,
                },
              )
            }
          />
        ) : (
          <div className="gentic-chart-empty" style={{ borderWidth: DONUT_WIDTH }} />
        )}
      </div>
      <ul className="gentic-chart-legend">
        {data.map((entry, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- labels may repeat; rows hold no state
          <li key={index} className={seriesClass(index)}>
            <Swatch />
            <span>{entry.label}</span>
            <span className="gentic-chart-value">{writeValue(values[index], format)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
