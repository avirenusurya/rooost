import { useMemo, useState } from 'react';
import { formatDuration, toDateKey } from '../board/dates';
import { activeSkills } from '../board/skills';
import type { Skill } from '../board/types';
import {
  changeText,
  compare,
  formatXp,
  growth,
  xpByWeek,
  xpInMonth,
  type GrowthRange,
  type WorkEvent,
} from '../board/xp';
import { Bars, ChartFrame, Legend, Lines, StackedColumns, Table, type Series } from './charts';

const WEEKS = 12;
/** Past this many, the smallest skills in the weekly bars become "Other". */
const MAX_STACKED = 6;

const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const shortMonth = new Intl.DateTimeFormat(undefined, { month: 'short' });
const monthYear = new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric' });

type ProgressPanelProps = {
  skills: Skill[];
  events: WorkEvent[];
  undatedXp: number;
  /** The running timer's XP and seconds, shown as a lighter piece of this week's bar. */
  pending: { xp: number; seconds: number };
  gamify: boolean;
  focus: string | null;
  onFocus: (id: string | null) => void;
  now: number;
};

export function ProgressPanel({ skills, events, undatedXp, pending, gamify, focus, onFocus, now }: ProgressPanelProps) {
  const [range, setRange] = useState<GrowthRange>('3m');
  // Charts follow the day, not every tick of the clock.
  const todayKey = toDateKey(new Date(now));
  const showArchived = focus !== null && skills.some((skill) => skill.id === focus && skill.archived);
  const shownSkills = showArchived ? skills : activeSkills(skills);
  const series: Series[] = shownSkills.map((skill) => ({ id: skill.id, name: skill.name, color: skill.color }));

  const weeks = useMemo(() => xpByWeek(events, WEEKS, new Date(now)), [events, todayKey]);
  const comparison = useMemo(() => compare(events, new Date(now)), [events, todayKey]);
  const grown = useMemo(
    () => growth(events, series.map((item) => item.id), range, new Date(now)),
    [events, range, todayKey, series.map((item) => item.id).join()],
  );
  const today = new Date(now);
  const thisMonth = useMemo(() => xpInMonth(events, new Date(today.getFullYear(), today.getMonth(), 1)), [events, todayKey]);
  const lastMonth = useMemo(() => xpInMonth(events, new Date(today.getFullYear(), today.getMonth() - 1, 1)), [events, todayKey]);

  const activeWeeks = weeks.filter((week) => week.total > 0).length;
  if (activeWeeks < 2 && comparison.weekSeconds === 0) {
    return (
      <section className="panel panel--progress" aria-label="Progress">
        <div className="panel-head">
          <h2>How it’s going</h2>
        </div>
        <p className="panel-empty">Your first weeks show up here. Track some time or finish a few cards.</p>
      </section>
    );
  }

  // Stack the biggest skills; fold the rest into Other so colours never run out.
  const weekTotals = new Map<string, number>();
  for (const week of weeks) for (const [id, value] of week.bySkill) weekTotals.set(id, (weekTotals.get(id) ?? 0) + value);
  const ranked = series.filter((item) => (weekTotals.get(item.id) ?? 0) > 0).sort((a, b) => (weekTotals.get(b.id) ?? 0) - (weekTotals.get(a.id) ?? 0));
  const keep = new Set(ranked.slice(0, ranked.length > MAX_STACKED ? MAX_STACKED - 1 : MAX_STACKED).map((item) => item.id));
  const stacked: Series[] = series.filter((item) => keep.has(item.id));
  const hasOther = ranked.length > keep.size;
  if (hasOther) stacked.push({ id: 'other', name: 'Other', color: 'other' });

  const weekLabel = (start: Date) => shortDay.format(start);
  const columns = weeks.map((week, index) => {
    const values = new Map<string, number>();
    if (gamify) {
      for (const [id, value] of week.bySkill) {
        const key = keep.has(id) ? id : 'other';
        if (key === 'other' && !hasOther) continue;
        values.set(key, (values.get(key) ?? 0) + value);
      }
      const unlinked = week.total - [...week.bySkill.values()].reduce((sum, value) => sum + value, 0);
      if (unlinked > 0.5 && hasOther) values.set('other', (values.get('other') ?? 0) + unlinked);
    } else {
      values.set('hours', week.seconds / 3600);
    }
    const isNow = index === weeks.length - 1;
    return {
      label: weekLabel(week.start),
      long: `Week of ${shortDay.format(week.start)}`,
      values,
      pending: isNow ? (gamify ? pending.xp : pending.seconds / 3600) : undefined,
    };
  });
  const hoursSeries: Series[] = [{ id: 'hours', name: 'Hours', color: 'green' }];
  const formatHours = (hours: number) => formatDuration(Math.round(hours * 3600));

  const weekChange = changeText(comparison.weekSeconds, comparison.lastWeekSeconds);
  const compareLine = [
    `${formatDuration(comparison.weekSeconds)} this week`,
    weekChange === 'new'
      ? 'new this week'
      : weekChange === 'same as'
        ? 'same as last week'
        : weekChange && `${weekChange} vs last week so far`,
    `${comparison.monthTasks} ${comparison.monthTasks === 1 ? 'task' : 'tasks'} this month (${comparison.lastMonthTasks} by this day last month)`,
  ]
    .filter(Boolean)
    .join(' · ');

  const balance = series
    .map((item) => ({ series: item, value: thisMonth.get(item.id) ?? 0, before: lastMonth.get(item.id) ?? 0 }))
    .filter((row) => row.value > 0 || row.before > 0)
    .sort((a, b) => b.value - a.value);

  const pointLabel = (date: Date) => (grown.monthly ? shortMonth.format(date) : shortDay.format(date));

  return (
    <section className="panel panel--progress" aria-label="Progress">
      <div className="panel-head">
        <h2>How it’s going</h2>
      </div>
      <p className="progress-compare">
        {compareLine}
      </p>

      <div className="progress-grid">
        <ChartFrame
          title={gamify ? 'XP per week' : 'Hours per week'}
          summary={`${gamify ? 'XP' : 'Hours'} for each of the last ${WEEKS} weeks.`}
          table={
            <Table
              head={['Week', ...(gamify ? stacked.map((item) => item.name) : ['Hours']), 'Total']}
              rows={columns.map((column) => {
                const total = [...column.values.values()].reduce((sum, value) => sum + value, 0);
                return [
                  column.long,
                  ...(gamify
                    ? stacked.map((item) => formatXp(column.values.get(item.id) ?? 0))
                    : [formatHours(column.values.get('hours') ?? 0)]),
                  gamify ? formatXp(total) : formatHours(total),
                ];
              })}
            />
          }
        >
          {gamify && <Legend series={stacked} focus={focus} onFocus={onFocus} />}
          <StackedColumns
            columns={columns}
            series={gamify ? stacked : hoursSeries}
            focus={gamify ? focus : null}
            format={gamify ? (value) => `${formatXp(value)} XP` : formatHours}
          />
        </ChartFrame>

        {gamify && series.length > 0 && (
          <ChartFrame
            title="Growth"
            summary="Total XP of each skill over time."
            actions={
              <div className="seg" role="group" aria-label="Range">
                {(['3m', '12m', 'all'] as GrowthRange[]).map((value) => (
                  <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}>
                    {value === 'all' ? 'All' : value === '3m' ? '3 months' : '12 months'}
                  </button>
                ))}
              </div>
            }
            table={
              <Table
                head={[grown.monthly ? 'Month' : 'Week', ...series.map((item) => item.name)]}
                rows={grown.points.map((point, index) => [
                  grown.monthly ? monthYear.format(point) : `Week of ${shortDay.format(point)}`,
                  ...series.map((item) => formatXp(grown.series.get(item.id)?.[index] ?? 0)),
                ])}
              />
            }
          >
            <Legend series={series} focus={focus} onFocus={onFocus} />
            <Lines
              points={grown.points.map(pointLabel)}
              lines={series.map((item) => ({ series: item, values: grown.series.get(item.id) ?? [] }))}
              focus={focus}
              format={(value) => `${formatXp(value)} XP`}
              pointLabel={(index) =>
                grown.monthly ? monthYear.format(grown.points[index]) : `Week of ${shortDay.format(grown.points[index])}`
              }
            />
          </ChartFrame>
        )}

        {gamify && balance.length > 0 && (
          <ChartFrame
            title="Balance this month"
            summary="Each skill's XP this month, with last month marked."
            table={
              <Table
                head={['Skill', 'This month', 'Last month']}
                rows={balance.map((row) => [row.series.name, formatXp(row.value), formatXp(row.before)])}
              />
            }
          >
            <Bars rows={balance} focus={focus} format={(value) => `${formatXp(value)} XP`} beforeName="Last month" />
            <p className="chart-note">
              <b aria-hidden="true" className="chart-marker-key" /> marks last month
            </p>
          </ChartFrame>
        )}
      </div>

      {gamify && undatedXp >= 1 && (
        <p className="chart-note">
          {formatXp(undatedXp)} XP from earlier work isn’t dated, so it’s in your totals but not in these charts.
        </p>
      )}
    </section>
  );
}
