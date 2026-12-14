import { activeDaysOf, consistency } from './consistency';
import { toDateKey } from './dates';
import { journalDays } from './profile';
import { mondayOf } from './stats';
import type { CircleLink, Workspace } from './types';
import type { WorkEvent } from './xp';

export const MAX_CIRCLE_MEMBERS = 12;
export const MAX_CIRCLE_NAME = 60;
export const MAX_MESSAGE = 2000;
export const MAX_SHARED_GOAL_TITLE = 60;
/** Codes skip 0/O, 1/I and L, so they read out loud without mistakes. */
export const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

export type SharedMetric = 'tasks' | 'hours' | 'xp';

/** What you publish when you share stats: numbers only, for this week. */
export type WeekStats = { week: string; activeDays: number; xp: number; streak: number; hours: number };

/** Cleans what someone typed or pasted: "ye6w-qjkj " becomes "YE6WQJKJ". Null if it can't be a code. */
export function readCode(input: string): string | null {
  const code = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length !== 8 || [...code].some((char) => !CODE_ALPHABET.includes(char))) return null;
  return code;
}

/** Shown as YE6W-QJKJ, easier to read and type than eight letters in a row. */
export function formatCode(code: string): string {
  return code.length === 8 ? `${code.slice(0, 4)}-${code.slice(4)}` : code;
}

export function weekOf(now: number): string {
  return toDateKey(mondayOf(new Date(now)));
}

export function weekStats(workspace: Workspace, events: WorkEvent[], now: number): WeekStats {
  const today = new Date(now);
  const week = weekOf(now);
  const todayKey = toDateKey(today);
  const inWeek = (day: string | null) => day !== null && day >= week && day <= todayKey;
  const days = new Set([...activeDaysOf(events), ...journalDays(workspace.journal)]);
  let xp = 0;
  let seconds = 0;
  for (const event of events) {
    if (!inWeek(event.day)) continue;
    xp += event.xp;
    if (event.kind === 'time') seconds += event.seconds;
  }
  return {
    week,
    activeDays: [...days].filter(inWeek).length,
    xp: Math.round(xp),
    streak: consistency(days, workspace.rest, today).streak,
    // The database refuses more than a week's worth, which only a broken clock could reach.
    hours: Math.min(168, Math.round((seconds / 3600) * 10) / 10),
  };
}

export type BoardRow = { userId: string; name: string; emoji: string; stats: WeekStats | null };
export type RankedRow = BoardRow & { place: number | null; leader: boolean };

/**
 * This week's leaderboard: active days first (showing up beats grinding), then XP.
 * Only the top three get a number, and people tied share it. Everyone else is listed
 * without one, so nobody is ever shown as last. Stats from another week count as zero.
 */
export function rankWeek(rows: BoardRow[], week: string): RankedRow[] {
  const score = (row: BoardRow) =>
    row.stats && row.stats.week === week ? { days: row.stats.activeDays, xp: row.stats.xp } : { days: 0, xp: 0 };
  const sorted = [...rows].sort((a, b) => {
    const left = score(a);
    const right = score(b);
    return right.days - left.days || right.xp - left.xp || a.name.localeCompare(b.name);
  });
  const ranked: RankedRow[] = [];
  let place = 0;
  sorted.forEach((row, index) => {
    const current = score(row);
    const previous = index > 0 ? score(sorted[index - 1]) : null;
    if (!previous || previous.days !== current.days || previous.xp !== current.xp) place = index + 1;
    const active = current.days > 0 || current.xp > 0;
    ranked.push({ ...row, place: active && place <= 3 ? place : null, leader: active && place === 1 });
  });
  return ranked;
}

/** Your part of a shared goal for its year: all your work, or only the skills you linked. */
export function contribution(
  goal: { id: string; metric: SharedMetric; year: number },
  events: WorkEvent[],
  links: CircleLink[],
): number {
  const skills = links.find((link) => link.goalId === goal.id)?.skillIds ?? [];
  const year = String(goal.year);
  let total = 0;
  for (const event of events) {
    if (!event.day?.startsWith(year)) continue;
    if (skills.length > 0 && !event.skillIds.some((id) => skills.includes(id))) continue;
    if (goal.metric === 'hours' && event.kind === 'time') total += event.seconds / 3600;
    else if (goal.metric === 'tasks' && event.kind === 'task') total += 1;
    else if (goal.metric === 'xp') total += event.xp;
  }
  return Math.round(total * 10) / 10;
}

export function metricUnit(metric: SharedMetric, value: number): string {
  if (metric === 'hours') return value === 1 ? 'hour' : 'hours';
  if (metric === 'tasks') return value === 1 ? 'task' : 'tasks';
  return 'XP';
}
