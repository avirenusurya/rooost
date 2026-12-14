import { useState } from 'react';
import { dotColor } from '../board/labels';
import { MIN_AXES, polygonPoint, type Axis } from '../board/profile';
import { formatXp } from '../board/xp';

const SIZE = 320;
const CENTER = SIZE / 2;
const RADIUS = 104;
const RINGS = [0.25, 0.5, 0.75, 1];

/**
 * Your life areas as one shape. Each axis runs from the centre (no XP) to the edge (your
 * strongest area), so a round shape means balance and a spike means focus.
 */
export function RadarChart({ axes, empty, summary }: { axes: Axis[]; empty: boolean; summary: string }) {
  const [active, setActive] = useState<number | null>(null);
  const [table, setTable] = useState(false);
  const count = axes.length;

  if (count < MIN_AXES) {
    return <p className="panel-empty">Add at least {MIN_AXES} skills and your shape appears here, one corner per area of life.</p>;
  }

  const ring = (share: number) =>
    axes.map((_, index) => polygonPoint(index, count, RADIUS * share, CENTER, CENTER).join(',')).join(' ');
  // A sliver of a minimum keeps a zero area visible as a point, not lost in the middle.
  const shape = axes
    .map((axis, index) => polygonPoint(index, count, RADIUS * Math.max(0.04, axis.share), CENTER, CENTER).join(','))
    .join(' ');
  const focus = active === null ? null : axes[active];

  return (
    <div className="radar">
      <div className="radar-tools">
        <label className="chart-table-toggle">
          <input type="checkbox" checked={table} onChange={(event) => setTable(event.target.checked)} />
          Show as table
        </label>
      </div>
      {table ? (
        <table className="chart-table">
          <thead>
            <tr>
              <th scope="col">Area</th>
              <th scope="col">Level</th>
              <th scope="col">XP</th>
              <th scope="col">Of your strongest</th>
            </tr>
          </thead>
          <tbody>
            {axes.map((axis) => (
              <tr key={axis.skill.id}>
                <th scope="row">
                  {axis.skill.icon} {axis.skill.name}
                </th>
                <td>{axis.level}</td>
                <td>{formatXp(axis.xp)}</td>
                <td>{Math.round(axis.share * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <svg
          className="radar-svg"
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          role="img"
          aria-label={summary || 'Your life areas'}
          onPointerLeave={() => setActive(null)}
        >
          {RINGS.map((share) => (
            <polygon key={share} points={ring(share)} className="radar-ring" />
          ))}
          {axes.map((axis, index) => {
            const [x, y] = polygonPoint(index, count, RADIUS, CENTER, CENTER);
            return <line key={axis.skill.id} x1={CENTER} y1={CENTER} x2={x} y2={y} className="radar-spoke" />;
          })}
          <polygon points={shape} className={empty ? 'radar-shape is-empty' : 'radar-shape'} />
          {!empty &&
            axes.map((axis, index) => {
              // An area with no XP stays a corner of the outline; a dot there would pile up in the middle.
              if (axis.xp === 0) return null;
              const [x, y] = polygonPoint(index, count, RADIUS * Math.max(0.04, axis.share), CENTER, CENTER);
              return (
                <circle
                  key={axis.skill.id}
                  cx={x}
                  cy={y}
                  r={active === index ? 6 : 4.5}
                  className="radar-dot"
                  style={{ fill: dotColor(axis.skill.color) }}
                />
              );
            })}
          {axes.map((axis, index) => {
            const [x, y] = polygonPoint(index, count, RADIUS + 26, CENTER, CENTER);
            const anchor = Math.abs(x - CENTER) < 4 ? 'middle' : x > CENTER ? 'start' : 'end';
            return (
              <g
                key={axis.skill.id}
                className={active === index ? 'radar-label is-active' : 'radar-label'}
                onPointerEnter={() => setActive(index)}
                onFocus={() => setActive(index)}
                onBlur={() => setActive(null)}
                tabIndex={0}
                aria-label={`${axis.skill.name}: level ${axis.level}, ${formatXp(axis.xp)} XP`}
              >
                {/* A wide, invisible target: easier to hover than the text itself. */}
                <circle cx={x} cy={y} r={22} className="radar-hit" />
                <text x={x} y={y - 2} textAnchor={anchor}>
                  {axis.skill.icon ? `${axis.skill.icon} ` : ''}
                  {axis.skill.name}
                </text>
                <text x={x} y={y + 14} textAnchor={anchor} className="radar-sub">
                  Lv {axis.level}
                </text>
              </g>
            );
          })}
          {empty && (
            <text x={CENTER} y={CENTER + 4} textAnchor="middle" className="radar-sub">
              Your shape fills in as you work
            </text>
          )}
        </svg>
      )}
      <p className="radar-note" aria-live="polite">
        {focus
          ? `${focus.skill.name}: level ${focus.level}, ${formatXp(focus.xp)} XP, ${Math.round(focus.share * 100)}% of your strongest area.`
          : summary}
      </p>
    </div>
  );
}
