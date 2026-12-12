import { dateFromKey, toDateKey } from './dates';
import { mondayOf } from './stats';
import type { RestSettings } from './types';

export const MAX_TOKENS = 3;
/** Good weeks it takes to earn one rest token. */
export const WEEKS_PER_TOKEN = 2;
export const MAX_REST_DAYS = 400;

export type WeekStatus = 'good' | 'covered' | 'missed' | 'rest' | 'current';

export type Week = { monday: string; active: number; needed: number; status: WeekStatus };

export type Consistency = {
  weeks: Week[];
  /** Weeks in a row kept, counting weeks a rest token covered. */
  streak: number;
  best: number;
  tokens: number;
  /** The last finished week broke a streak: say "fresh start", never "streak lost". */
  freshStart: boolean;
  /** Good weeks banked toward the next token. */
  towardToken: number;
};

export function isRestDay(day: string, rest: RestSettings): boolean {
  return rest.days.includes(day) || rest.weekdays.includes(dateFromKey(day).getDay());
}

/**
 * Weekly consistency, worked out from the days you were active. A week is good when
 * it has enough active days, where rest days lower what's needed. A missed week spends
 * a rest token if there is one, and the streak carries on. Nothing here is stored, so
 * undo, import and sync can never leave it wrong.
 */
export function consistency(activeDays: Set<string>, rest: RestSettings, today = new Date()): Consistency {
  const result: Consistency = { weeks: [], streak: 0, best: 0, tokens: 0, freshStart: false, towardToken: 0 };
  if (activeDays.size === 0) return result;

  const first = [...activeDays].reduce((a, b) => (a < b ? a : b));
  const thisMonday = mondayOf(today);
  const todayKey = toDateKey(today);
  const target = Math.min(7, Math.max(1, Math.round(rest.weeklyTarget) || 1));

  for (const monday = mondayOf(dateFromKey(first)); monday <= thisMonday; monday.setDate(monday.getDate() + 7)) {
    const current = monday.getTime() === thisMonday.getTime();
    let active = 0;
    let restDays = 0;
    for (let offset = 0; offset < 7; offset += 1) {
      const key = toDateKey(new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + offset));
      if (current && key > todayKey) {
        // Days still to come can't be active yet, but known rest days already lower the bar.
        if (isRestDay(key, rest)) restDays += 1;
        continue;
      }
      if (activeDays.has(key)) active += 1;
      else if (isRestDay(key, rest)) restDays += 1;
    }
    const needed = Math.min(target, 7 - restDays);
    let status: WeekStatus;
    if (needed <= 0) status = 'rest';
    else if (active >= needed) status = 'good';
    else if (current) status = 'current';
    else if (result.tokens > 0) status = 'covered';
    else status = 'missed';

    if (status === 'good') {
      result.streak += 1;
      result.towardToken += 1;
      if (result.towardToken >= WEEKS_PER_TOKEN) {
        result.towardToken = 0;
        result.tokens = Math.min(MAX_TOKENS, result.tokens + 1);
      }
    } else if (status === 'covered') {
      result.tokens -= 1;
      result.streak += 1;
    } else if (status === 'missed') {
      result.streak = 0;
      result.towardToken = 0;
    }
    result.best = Math.max(result.best, result.streak);
    result.weeks.push({ monday: toDateKey(monday), active, needed: Math.max(0, needed), status });
  }

  const finished = result.weeks.filter((week) => week.status !== 'current' && week.status !== 'rest');
  result.freshStart = finished.length > 0 && finished[finished.length - 1].status === 'missed' && result.best > 0;
  return result;
}

/** Every day with any work: tracked time, a finished card or a habit met. */
export function activeDaysOf(events: { day: string | null }[]): Set<string> {
  const days = new Set<string>();
  for (const event of events) if (event.day) days.add(event.day);
  return days;
}
