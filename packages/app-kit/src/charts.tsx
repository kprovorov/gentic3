import { barChart, getBounds, lineChart, pieChart } from "chartist";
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
import { addStyles } from "./internal.ts";

// Charts Gentic Apps import as `gentic/charts`. Chartist draws SVG whose colors are the theme's CSS
// variables, so a theme change needs no redraw. What it leaves out is here: fitting labels to a
// narrow app, reading values by pointer, keyboard and screen reader, and the legend.
const SERIES_CLASSES = 12;
const THEME_COLORS = 6;
const seriesVariable = (index: number) => `--gentic-series-${index % SERIES_CLASSES}`;
const seriesClass = (index: number) => `gentic-series-${index % SERIES_CLASSES}`;

addStyles(
  css +
    Array.from(
      { length: SERIES_CLASSES },
      (_, index) =>
        `@layer gentic{.${seriesClass(index)}{--gentic-series:var(${seriesVariable(index)},var(--chart-${(index % THEME_COLORS) + 1}))}}`,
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

const formatPlain = (value: number) =>
  value.toLocaleString(document.documentElement.lang || undefined);

const colorOverrides = (colors: ReadonlyArray<string | undefined>) =>
  Object.fromEntries(
    colors.flatMap((color, index) =>
      color === undefined ? [] : [[seriesVariable(index), color] as const],
    ),
  ) as CSSProperties;

function useSize() {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ width: 0, rem: 16 });
  // oxlint-disable-next-line gentic/no-unreasoned-state-sync -- follows the element's size, which only the browser knows
  useLayoutEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = () =>
      setSize({
        width: element.clientWidth,
        rem: Number.parseFloat(getComputedStyle(document.documentElement).fontSize),
      });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, size] as const;
}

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
/** Of the 0.75rem labels, in rem. A little wide, so labels never collide. */
const CHARACTER_WIDTH = 0.47;

function AxisChart({
  kind,
  label,
  data,
  x,
  y,
  format = formatPlain,
  height = 220,
}: ChartProps & { readonly kind: "line" | "bar" }) {
  const [frame, { width, rem }] = useSize();
  const [active, setActive] = useState<number>();
  const series = (typeof y === "string" ? [y] : y).map((entry) =>
    typeof entry === "string"
      ? { key: entry, label: entry, color: undefined }
      : { key: entry.key, label: entry.label ?? entry.key, color: entry.color },
  );
  const names = data.map((row) => String(row[x] ?? ""));
  const values = series.map(({ key }) =>
    data.map((row) => {
      const value = row[key];
      return typeof value === "number" && Number.isFinite(value) ? value : null;
    }),
  );
  const count = data.length;
  const present = values.flat().filter((value) => value !== null);
  const textWidth = (texts: ReadonlyArray<string>) =>
    Math.max(1, ...texts.map((text) => text.length)) * CHARACTER_WIDTH * rem;
  const low = Math.min(0, ...present);
  const high = Math.max(low === 0 && present.every((value) => value === 0) ? 1 : 0, ...present);
  const ticks = getBounds(height - TOP - LABEL_HEIGHT, { low, high }, TICK_SPACE).values.map(
    format,
  );

  // A line runs edge to edge, with its points on the edges; a bar stands in the middle of its step.
  const line = kind === "line";
  const longestName = textWidth(names) + 8;
  const left = textWidth(ticks) + VALUE_LABEL_GAP;
  const right = line ? Math.max(RIGHT, longestName / 2) : RIGHT;
  const plotWidth = Math.max(0, width - left - right);
  const step = plotWidth / Math.max(1, line ? count - 1 : count);
  const barWidth = Math.max(1, Math.min(32, (step * 0.7) / series.length));
  const everyNth = step === 0 ? 1 : Math.max(1, Math.ceil(longestName / step));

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
          labelTransform: (name, index) => (index % everyNth === 0 ? name : null),
        },
        axisY: {
          offset: left,
          labelTransform: (value) => format(Number(value)),
          scaleMinSpace: TICK_SPACE,
        },
        referenceValue: 0,
        ...(line ? { lineSmooth: false, fullWidth: true } : { seriesBarDistance: barWidth + 2 }),
      },
    );
  };

  const shown = active !== undefined && active < count ? active : undefined;
  const reading = (index: number) =>
    `${names[index]}: ${series
      .map((entry, at) => {
        const value = values[at]?.[index];
        return `${entry.label} ${typeof value === "number" ? format(value) : "–"}`;
      })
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
        {width === 0 ? null : (
          <Marks key={JSON.stringify([kind, names, values, width, height, ticks])} draw={draw} />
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
              {series.map((entry, index) => {
                const value = values[index]?.[shown];
                return (
                  <LegendRow key={entry.key} index={index} label={entry.label}>
                    {typeof value === "number" ? format(value) : "–"}
                  </LegendRow>
                );
              })}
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
                {series.map((entry, index) => {
                  const value = values[index]?.[row];
                  return <td key={entry.key}>{typeof value === "number" ? format(value) : ""}</td>;
                })}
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

/** Parts of a whole. The legend beside it lists each part's value. */
export function DonutChart({
  label,
  data,
  format = formatPlain,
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
  const values = data.map(({ value }) => (Number.isFinite(value) ? Math.max(0, value) : 0));
  return (
    <figure
      className="gentic-chart"
      data-kind="donut"
      style={colorOverrides(data.map(({ color }) => color))}
      aria-label={label}
    >
      <div className="gentic-chart-plot" style={{ width: size, height: size }}>
        <Marks
          key={JSON.stringify([values, size])}
          draw={(element) =>
            pieChart(
              element,
              {
                series: values.map((value, index) => ({ value, className: seriesClass(index) })),
              },
              {
                donut: true,
                donutWidth: 24,
                showLabel: false,
                ignoreEmptyValues: true,
                chartPadding: 0,
                width: size,
                height: size,
              },
            )
          }
        />
      </div>
      <ul className="gentic-chart-legend">
        {data.map((entry, index) => (
          // oxlint-disable-next-line react/no-array-index-key -- labels may repeat; rows hold no state
          <li key={index} className={seriesClass(index)}>
            <Swatch />
            <span>{entry.label}</span>
            <span className="gentic-chart-value">{format(entry.value)}</span>
          </li>
        ))}
      </ul>
    </figure>
  );
}
