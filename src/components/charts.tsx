import { useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode, type RefObject } from 'react';
import { dotColor } from '../board/labels';
import type { LabelColor } from '../board/types';

/**
 * Small hand-drawn SVG charts. Identity never rests on colour alone: every
 * chart has a legend or row names, a hover tooltip, and a table view, because
 * people pick skill colours themselves and two may look alike.
 */

export type Series = { id: string; name: string; color: LabelColor | 'other' };

export function seriesColor(series: Series): string {
  return series.color === 'other' ? 'var(--ink-3)' : dotColor(series.color);
}

export function useWidth(ref: RefObject<HTMLElement | null>, fallback = 600): number {
  const [width, setWidth] = useState(fallback);
  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const measure = () => setWidth(Math.max(200, Math.floor(node.clientWidth)));
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** A round axis maximum and its ticks: 0, 50, 100, 150… */
export function niceScale(max: number, count = 4): { top: number; ticks: number[] } {
  if (max <= 0) return { top: 1, ticks: [0, 1] };
  const raw = max / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((candidate) => candidate >= raw) ?? raw;
  const top = Math.ceil(max / step) * step;
  const ticks: number[] = [];
  for (let value = 0; value <= top + step / 2; value += step) ticks.push(Math.round(value * 1000) / 1000);
  return { top, ticks };
}

export function tickLabel(value: number): string {
  if (value >= 10000) return `${Math.round(value / 100) / 10}K`;
  return Math.round(value).toLocaleString();
}

export function Legend({ series, focus, onFocus }: { series: Series[]; focus?: string | null; onFocus?: (id: string | null) => void }) {
  if (series.length < 2) return null;
  return (
    <ul className="chart-legend">
      {series.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            className={focus && focus !== item.id ? 'is-faded' : undefined}
            aria-pressed={focus === item.id}
            disabled={!onFocus}
            onClick={() => onFocus?.(focus === item.id ? null : item.id)}
          >
            <i style={{ background: seriesColor(item) }} />
            {item.name}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Title row with a "Show as table" switch; the chart and its table are interchangeable. */
export function ChartFrame({
  title,
  summary,
  actions,
  table,
  children,
}: {
  title: string;
  /** One sentence a screen reader hears instead of the drawing. */
  summary: string;
  actions?: ReactNode;
  table: ReactNode;
  children: ReactNode;
}) {
  const [asTable, setAsTable] = useState(false);
  return (
    <figure className="chart">
      <figcaption className="chart-head">
        <h3>{title}</h3>
        <div className="chart-actions">
          {actions}
          <button type="button" className="chart-switch" aria-pressed={asTable} onClick={() => setAsTable((value) => !value)}>
            {asTable ? 'Show chart' : 'Show as table'}
          </button>
        </div>
      </figcaption>
      <p className="visually-hidden">{summary}</p>
      {asTable ? <div className="chart-table-wrap">{table}</div> : children}
    </figure>
  );
}

export function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  // Flips to the left of the pointer near the right edge, so it never runs off the chart.
  const flip = x > width - 180;
  return (
    <div className="chart-tip" role="presentation" style={{ left: flip ? undefined : x + 12, right: flip ? width - x + 12 : undefined, top: y }}>
      {children}
    </div>
  );
}

const PAD = { top: 12, right: 12, bottom: 26, left: 40 };

/* Stacked columns: one per week, one segment per series. */

export type Column = { label: string; long: string; values: Map<string, number>; pending?: number };

export function StackedColumns({
  columns,
  series,
  focus,
  format,
  height = 200,
}: {
  columns: Column[];
  series: Series[];
  focus: string | null;
  format: (value: number) => string;
  height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [hover, setHover] = useState<number | null>(null);
  const totals = columns.map((column) => {
    let sum = column.pending ?? 0;
    for (const value of column.values.values()) sum += value;
    return sum;
  });
  const { top, ticks } = niceScale(Math.max(...totals, 0));
  const plotW = width - PAD.left - PAD.right;
  const plotH = height - PAD.top - PAD.bottom;
  const band = plotW / Math.max(1, columns.length);
  const barW = Math.min(24, band * 0.6);
  const y = (value: number) => PAD.top + plotH - (value / top) * plotH;
  const GAP = 2;

  return (
    <div className="chart-box" ref={box} onPointerLeave={() => setHover(null)}>
      <svg width={width} height={height} role="img" aria-hidden="true">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - PAD.right} y1={y(tick)} y2={y(tick)} className="chart-grid" />
            <text x={PAD.left - 8} y={y(tick)} className="chart-tick" textAnchor="end" dominantBaseline="middle">
              {tickLabel(tick)}
            </text>
          </g>
        ))}
        {columns.map((column, index) => {
          const cx = PAD.left + band * index + band / 2;
          let cursor = 0;
          const parts: ReactNode[] = [];
          const segments = series
            .map((item) => ({ item, value: column.values.get(item.id) ?? 0 }))
            .filter((part) => part.value > 0);
          if (column.pending) segments.push({ item: { id: 'pending', name: 'Running timer', color: 'other' }, value: column.pending });
          segments.forEach((part, partIndex) => {
            const y0 = y(cursor);
            const y1 = y(cursor + part.value);
            cursor += part.value;
            const last = partIndex === segments.length - 1;
            const h = Math.max(0, y0 - y1 - (partIndex > 0 ? GAP : 0));
            if (h < 0.5) return;
            const faded = (focus && part.item.id !== focus) || part.item.id === 'pending';
            const r = last ? Math.min(4, h, barW / 2) : 0;
            const x = cx - barW / 2;
            const topY = y0 - (partIndex > 0 ? GAP : 0) - h;
            // Rounded at the data end only; square where it meets the baseline or the segment below.
            const d = `M${x},${topY + h} V${topY + r} Q${x},${topY} ${x + r},${topY} H${x + barW - r} Q${x + barW},${topY} ${x + barW},${topY + r} V${topY + h} Z`;
            parts.push(
              <path
                key={part.item.id}
                d={d}
                fill={seriesColor(part.item)}
                opacity={faded ? 0.28 : 1}
                className={part.item.id === 'pending' ? 'chart-pending' : undefined}
              />,
            );
          });
          return (
            <g key={column.label + index}>
              {parts}
              {(index % Math.ceil(columns.length / 6) === 0 || index === columns.length - 1) && (
                <text x={cx} y={height - 8} className="chart-tick" textAnchor="middle">
                  {column.label}
                </text>
              )}
              <rect
                x={cx - band / 2}
                y={PAD.top}
                width={band}
                height={plotH}
                fill="transparent"
                onPointerEnter={() => setHover(index)}
              />
            </g>
          );
        })}
      </svg>
      {hover !== null && (
        <Tooltip x={PAD.left + band * hover + band / 2} y={PAD.top} width={width}>
          <b>{columns[hover].long}</b>
          {series
            .filter((item) => (columns[hover].values.get(item.id) ?? 0) > 0)
            .map((item) => (
              <span key={item.id}>
                <i style={{ background: seriesColor(item) }} />
                {item.name} <em>{format(columns[hover].values.get(item.id) ?? 0)}</em>
              </span>
            ))}
          {Boolean(columns[hover].pending) && (
            <span>
              <i className="chart-pending-key" />
              Running timer <em>{format(columns[hover].pending!)}</em>
            </span>
          )}
          <span className="chart-tip-total">
            Total <em>{format(totals[hover])}</em>
          </span>
        </Tooltip>
      )}
    </div>
  );
}

/* Lines over time with a crosshair. */

export type Line = { series: Series; values: number[] };

export function Lines({
  points,
  lines,
  focus,
  format,
  pointLabel,
  reference,
  height = 220,
}: {
  points: string[];
  lines: Line[];
  focus: string | null;
  format: (value: number) => string;
  /** Long label for the tooltip of each point. */
  pointLabel: (index: number) => string;
  /** A dashed line, such as the pace a goal needs. Values per point. */
  reference?: { name: string; values: number[] };
  height?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box);
  const [hover, setHover] = useState<number | null>(null);
  const all = [...lines.flatMap((line) => line.values), ...(reference?.values ?? [])];
  const { top, ticks } = niceScale(Math.max(0, ...all));
  // End labels need room on the right when there are few lines.
  const labelled = lines.length <= 4;
  const right = labelled ? 96 : PAD.right;
  const plotW = width - PAD.left - right;
  const plotH = height - PAD.top - PAD.bottom;
  const x = (index: number) => PAD.left + (points.length <= 1 ? plotW : (index / (points.length - 1)) * plotW);
  const y = (value: number) => PAD.top + plotH - (value / top) * plotH;
  const path = (values: number[]) =>
    values.map((value, index) => `${index === 0 ? 'M' : 'L'}${x(index).toFixed(1)},${y(value).toFixed(1)}`).join(' ');

  // End labels: placed at each line's end, dropped when two would overlap.
  const ends = lines
    .map((line) => ({ line, y: y(line.values[line.values.length - 1] ?? 0) }))
    .sort((a, b) => a.y - b.y);
  const shown = new Set<string>();
  let lastY = -Infinity;
  for (const end of ends) {
    if (end.y - lastY >= 14) {
      shown.add(end.line.series.id);
      lastY = end.y;
    }
  }

  // The reference label steps aside from a line label sitting at the same height.
  let referenceY = reference ? y(reference.values[reference.values.length - 1] ?? 0) : 0;
  const crowded = ends.find((end) => labelled && shown.has(end.line.series.id) && Math.abs(end.y - referenceY) < 14);
  if (crowded) referenceY = crowded.y <= referenceY ? crowded.y + 14 : crowded.y - 14;

  const onMove = (event: PointerEvent<SVGRectElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = (event.clientX - rect.left) / rect.width;
    setHover(Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1)))));
  };

  const labelEvery = Math.ceil(points.length / 6);

  return (
    <div className="chart-box" ref={box} onPointerLeave={() => setHover(null)}>
      <svg width={width} height={height} aria-hidden="true">
        {ticks.map((tick) => (
          <g key={tick}>
            <line x1={PAD.left} x2={width - right} y1={y(tick)} y2={y(tick)} className="chart-grid" />
            <text x={PAD.left - 8} y={y(tick)} className="chart-tick" textAnchor="end" dominantBaseline="middle">
              {tickLabel(tick)}
            </text>
          </g>
        ))}
        {points.map((label, index) =>
          index % labelEvery === 0 || index === points.length - 1 ? (
            <text key={index} x={x(index)} y={height - 8} className="chart-tick" textAnchor="middle">
              {label}
            </text>
          ) : null,
        )}
        {reference && (
          <g>
            <path d={path(reference.values)} className="chart-reference" />
            <text
              x={x(reference.values.length - 1) + 6}
              y={referenceY}
              className="chart-ref-label"
              dominantBaseline="middle"
            >
              {reference.name}
            </text>
          </g>
        )}
        {lines.map((line) => {
          const faded = focus !== null && focus !== line.series.id;
          const last = line.values.length - 1;
          return (
            <g key={line.series.id} opacity={faded ? 0.2 : 1}>
              <path d={path(line.values)} fill="none" stroke={seriesColor(line.series)} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              {last >= 0 && (
                <circle cx={x(last)} cy={y(line.values[last])} r={4} fill={seriesColor(line.series)} className="chart-dot" />
              )}
              {labelled && shown.has(line.series.id) && last >= 0 && (
                <text x={x(last) + 10} y={y(line.values[last])} className="chart-end-label" dominantBaseline="middle">
                  {line.series.name}
                </text>
              )}
            </g>
          );
        })}
        {hover !== null && (
          <g>
            <line x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={PAD.top + plotH} className="chart-crosshair" />
            {lines.map((line) => (
              <circle
                key={line.series.id}
                cx={x(hover)}
                cy={y(line.values[hover] ?? 0)}
                r={4}
                fill={seriesColor(line.series)}
                className="chart-dot"
              />
            ))}
          </g>
        )}
        <rect x={PAD.left} y={PAD.top} width={plotW} height={plotH} fill="transparent" onPointerMove={onMove} onPointerDown={onMove} />
      </svg>
      {hover !== null && (
        <Tooltip x={x(hover)} y={PAD.top} width={width}>
          <b>{pointLabel(hover)}</b>
          {lines.map((line) => (
            <span key={line.series.id}>
              <i style={{ background: seriesColor(line.series) }} />
              {line.series.name} <em>{format(line.values[hover] ?? 0)}</em>
            </span>
          ))}
          {reference && (
            <span>
              <i className="chart-ref-key" />
              {reference.name} <em>{format(reference.values[hover] ?? 0)}</em>
            </span>
          )}
        </Tooltip>
      )}
    </div>
  );
}

/* Horizontal bars, one row per series, with a marker for the period before. */

export type BarRow = { series: Series; value: number; before: number };

export function Bars({ rows, focus, format, beforeName }: { rows: BarRow[]; focus: string | null; format: (value: number) => string; beforeName: string }) {
  const max = Math.max(1, ...rows.map((row) => Math.max(row.value, row.before)));
  return (
    <ul className="chart-bars">
      {rows.map((row) => (
        <li
          key={row.series.id}
          className={focus && focus !== row.series.id ? 'is-faded' : undefined}
          title={`${row.series.name}: ${format(row.value)}, ${beforeName.toLowerCase()} ${format(row.before)}`}
        >
          <span className="chart-bar-name">{row.series.name}</span>
          <span className="chart-bar-track">
            <i style={{ width: `${(row.value / max) * 100}%`, background: seriesColor(row.series) }} />
            {row.before > 0 && <b style={{ left: `${(row.before / max) * 100}%` }} aria-hidden="true" />}
          </span>
          <span className="chart-bar-value">{format(row.value)}</span>
        </li>
      ))}
    </ul>
  );
}

export function Table({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="chart-table">
      <thead>
        <tr>
          {head.map((cell) => (
            <th key={cell} scope="col">
              {cell}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, index) => (
          <tr key={index}>
            {row.map((cell, cellIndex) => (cellIndex === 0 ? <th key={cellIndex} scope="row">{cell}</th> : <td key={cellIndex}>{cell}</td>))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}
