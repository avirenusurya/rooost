import { dateFromKey, formatDuration, toDateKey } from './dates';
import { SkillIndex } from './skills';
import { withRunningTimer, eachDay } from './stats';
import { uid, type Goal, type GoalMetric, type Workspace } from './types';
import type { WorkEvent } from './xp';

export const MAX_GOALS_PER_YEAR = 10;
export const MAX_GOAL_TITLE = 60;
export const MAX_GOAL_UNIT = 12;
export const MAX_CARD_GOALS = 2;
export const MAX_GOAL_ENTRIES = 500;
export const MAX_PER_CARD = 10000;
/** Within this share of the target counts as on pace. */
const ON_PACE_SHARE = 0.02;
/** A projection from fewer days than this would mostly be noise. */
const MIN_DAYS_FOR_PROJECTION = 7;

export const METRIC_LABELS: Record<GoalMetric, string> = {
  tasks: 'Tasks finished',
  hours: 'Hours tracked',
  xp: 'XP earned',
  manual: 'My own number',
};

export function yearEnd(year: number): string {
  return `${year}-12-31`;
}

export function yearStart(year: number): string {
  return `${year}-01-01`;
}

/** Days from a to b, counting both. */
export function daysBetween(a: string, b: string): number {
  return Math.round((dateFromKey(b).getTime() - dateFromKey(a).getTime()) / 86400000) + 1;
}

export function goalsOfYear(goals: Goal[], year: number): Goal[] {
  return goals.filter((goal) => goal.year === year && !goal.archived);
}

export function newGoal(fields: Pick<Goal, 'title' | 'metric' | 'target'> & Partial<Goal>, today = new Date()): Goal {
  const year = fields.year ?? today.getFullYear();
  const todayKey = toDateKey(today);
  const start = todayKey.startsWith(String(year)) ? todayKey : yearStart(year);
  return {
    id: uid(),
    year,
    startDay: start,
    sources: { tagIds: [], skillIds: [] },
    entries: [],
    createdAt: today.getTime(),
    ...fields,
  };
}

/** Does this piece of work count toward the goal? Linked cards always do. */
export function counts(goal: Goal, event: Pick<WorkEvent, 'goalIds' | 'labelIds' | 'skillIds'>): boolean {
  return (
    event.goalIds.includes(goal.id) ||
    event.labelIds.some((id) => goal.sources.tagIds.includes(id)) ||
    event.skillIds.some((id) => goal.sources.skillIds.includes(id))
  );
}

/** How much one piece of work adds, in the goal's own unit (hours for hours goals). */
function amountOf(goal: Goal, event: WorkEvent): number {
  switch (goal.metric) {
    case 'tasks':
      return event.kind === 'task' && counts(goal, event) ? 1 : 0;
    case 'hours':
      return event.kind === 'time' && counts(goal, event) ? event.seconds / 3600 : 0;
    case 'xp': {
      // Only the share earned by the goal's own skills.
      const matching = event.skillIds.filter((id) => goal.sources.skillIds.includes(id)).length;
      return matching === 0 ? 0 : (event.xp * matching) / event.skillIds.length;
    }
    case 'manual':
      return event.kind === 'task' && counts(goal, event) ? (goal.perCard ?? 1) : 0;
  }
}

export type Contributor = { cardId: string; title: string; amount: number };

export type GoalProgress = {
  value: number;
  /** From the running timer, not yet saved. */
  pending: number;
  expected: number;
  /** Value minus expected. */
  delta: number;
  onPace: boolean;
  projection: number | null;
  reached: boolean;
  /** Running total for each day from the start day to today (or Dec 31). */
  series: { day: string; value: number }[];
  /** Total days in the window, for drawing the pace line. */
  windowDays: number;
  contributors: Contributor[];
  /** No sources, no linked cards and no entries: nothing can count yet. */
  nothingCounts: boolean;
};

export function goalProgress(
  goal: Goal,
  events: WorkEvent[],
  workspace: Workspace,
  now: number,
): GoalProgress {
  const start = goal.startDay;
  const end = yearEnd(goal.year);
  const todayKey = toDateKey(new Date(now));
  const inWindow = (day: string | null) => day !== null && day >= start && day <= end;

  const byDay = new Map<string, number>();
  const byCard = new Map<string, Contributor>();
  let value = 0;
  let linked = false;

  for (const event of events) {
    if (event.goalIds.includes(goal.id)) linked = true;
    if (!inWindow(event.day)) continue;
    const amount = amountOf(goal, event);
    if (amount === 0) continue;
    value += amount;
    byDay.set(event.day!, (byDay.get(event.day!) ?? 0) + amount);
    const contributor = byCard.get(event.cardId) ?? { cardId: event.cardId, title: event.title, amount: 0 };
    contributor.amount += amount;
    byCard.set(event.cardId, contributor);
  }

  if (goal.metric === 'manual') {
    for (const entry of goal.entries) {
      if (!inWindow(entry.day)) continue;
      value += entry.amount;
      byDay.set(entry.day, (byDay.get(entry.day) ?? 0) + entry.amount);
    }
  }

  if (!linked) {
    linked = workspace.boards.some((board) =>
      Object.values(board.cards).some((card) => card.goalIds?.includes(goal.id)),
    );
  }

  // The running timer, if its card counts. Shown lighter, and never celebrated until saved.
  let pending = 0;
  if (goal.metric === 'hours' || goal.metric === 'xp') {
    const [running] = withRunningTimer([], workspace.timer, now);
    const card = running && workspace.boards.find((board) => board.cards[running.cardId])?.cards[running.cardId];
    if (running && card) {
      const skillIds = new SkillIndex(workspace.skills).ofCard(card);
      const match = { goalIds: card.goalIds ?? [], labelIds: card.labelIds, skillIds };
      eachDay(running, (day, seconds) => {
        if (!inWindow(day)) return;
        if (goal.metric === 'hours' && counts(goal, match)) pending += seconds / 3600;
        if (goal.metric === 'xp' && skillIds.length > 0) {
          const matching = skillIds.filter((id) => goal.sources.skillIds.includes(id)).length;
          pending += ((seconds / 60) * matching) / skillIds.length;
        }
      });
    }
  }

  const windowDays = Math.max(1, daysBetween(start, end));
  const elapsed = todayKey < start ? 0 : todayKey > end ? windowDays : daysBetween(start, todayKey);
  const expected = (goal.target * elapsed) / windowDays;
  const delta = value - expected;
  const shown = Math.max(0, value);

  const series: { day: string; value: number }[] = [];
  const last = todayKey < end ? todayKey : end;
  if (last >= start) {
    let running = 0;
    for (let cursor = dateFromKey(start); toDateKey(cursor) <= last; cursor.setDate(cursor.getDate() + 1)) {
      const key = toDateKey(cursor);
      running += byDay.get(key) ?? 0;
      series.push({ day: key, value: Math.max(0, running) });
    }
  }

  const sources = goal.sources.tagIds.length + goal.sources.skillIds.length;
  const nothingCounts =
    goal.metric === 'xp'
      ? goal.sources.skillIds.length === 0
      : sources === 0 && !linked && (goal.metric !== 'manual' || goal.entries.length === 0);

  return {
    value: shown,
    pending,
    expected,
    delta,
    onPace: Math.abs(delta) <= goal.target * ON_PACE_SHARE,
    projection:
      elapsed >= MIN_DAYS_FOR_PROJECTION && elapsed < windowDays ? Math.max(0, (value / elapsed) * windowDays) : null,
    reached: shown >= goal.target,
    series,
    windowDays,
    contributors: [...byCard.values()].sort((a, b) => b.amount - a.amount),
    nothingCounts,
  };
}

/** "12", "3h 20m", "1,250 XP", "4.5 km". */
export function formatGoalValue(goal: Goal, value: number): string {
  switch (goal.metric) {
    case 'tasks':
      return `${Math.floor(value + 1e-9)}`;
    case 'hours':
      return formatDuration(Math.round(value * 3600));
    case 'xp':
      return `${Math.floor(value).toLocaleString()} XP`;
    case 'manual': {
      const rounded = Math.round(value * 10) / 10;
      return `${rounded.toLocaleString()}${goal.unit ? ` ${goal.unit}` : ''}`;
    }
  }
}

export function formatTarget(goal: Goal): string {
  return goal.metric === 'hours' ? `${goal.target}h` : formatGoalValue(goal, goal.target);
}

/** One calm line: "3 ahead of pace", "On pace", "12h to catch up". */
export function paceText(goal: Goal, progress: GoalProgress, todayKey: string): string {
  if (progress.reached) return 'Reached';
  if (todayKey < goal.startDay) return 'Starts soon';
  if (todayKey > yearEnd(goal.year)) return 'Year ended';
  if (progress.onPace) return 'On pace';
  const gap = Math.abs(progress.delta);
  const amount =
    goal.metric === 'tasks'
      ? `${Math.max(1, Math.round(gap))} ${Math.round(gap) === 1 ? 'task' : 'tasks'}`
      : formatGoalValue(goal, gap);
  return progress.delta > 0 ? `${amount} ahead of pace` : `${amount} to catch up`;
}

export function projectionText(goal: Goal, progress: GoalProgress): string | null {
  if (progress.projection === null || progress.reached) return null;
  return `At this rate: about ${formatGoalValue(goal, progress.projection)} by Dec 31`;
}

/** Copies of a year's goals for the next year, and which old id becomes which new one. */
export function carryOver(goals: Goal[], fromYear: number, now = Date.now()) {
  const copies: Goal[] = [];
  const relink: [string, string][] = [];
  for (const goal of goalsOfYear(goals, fromYear)) {
    const copy: Goal = {
      ...goal,
      id: uid(),
      year: fromYear + 1,
      startDay: yearStart(fromYear + 1),
      entries: [],
      createdAt: now,
      celebrated: false,
    };
    copies.push(copy);
    relink.push([goal.id, copy.id]);
  }
  return { goals: copies, relink };
}
