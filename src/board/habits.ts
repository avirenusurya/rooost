import { dateFromKey, toDateKey } from './dates';
import { mondayOf } from './stats';
import type { CheckIn, Habit, HabitKind, Workspace } from './types';

export const MAX_HABITS = 12;
export const MAX_HABIT_NAME = 32;
export const MAX_HABIT_UNIT = 12;
export const MAX_COUNT_TARGET = 100;
/** XP for a day a habit is met. Small on purpose, so habits can't outweigh real work. */
export const HABIT_XP = 5;
/** Today and the 6 days before can be filled in; older days are read-only. */
export const EDITABLE_DAYS = 7;

export const HABIT_KINDS: Record<HabitKind, { label: string; hint: string }> = {
  check: { label: 'Yes / no', hint: 'Did it or didn’t' },
  count: { label: 'Count', hint: 'Water ×8, pages, push-ups' },
  number: { label: 'Number', hint: 'Sleep hours, weight' },
};

export const STARTER_HABITS: { name: string; icon: string; kind: HabitKind; target: number; unit?: string; perWeek: number }[] = [
  { name: 'Meditate', icon: '🧘', kind: 'check', target: 1, perWeek: 5 },
  { name: 'Water', icon: '💧', kind: 'count', target: 8, unit: 'glasses', perWeek: 7 },
  { name: 'Read', icon: '📖', kind: 'count', target: 10, unit: 'pages', perWeek: 5 },
  { name: 'Sleep', icon: '😴', kind: 'number', target: 1, unit: 'hours', perWeek: 7 },
  { name: 'Walk', icon: '🚶', kind: 'check', target: 1, perWeek: 4 },
];

export function activeHabits(habits: Habit[]): Habit[] {
  return habits.filter((habit) => !habit.archived);
}

/** A habit's value on each day: the sum of taps, or for number habits the latest entry. */
export function dayValues(habit: Habit, checkIns: CheckIn[]): Map<string, number> {
  const values = new Map<string, number>();
  const latest = new Map<string, number>();
  for (const checkIn of checkIns) {
    if (checkIn.habitId !== habit.id) continue;
    if (habit.kind === 'number') {
      if (checkIn.at >= (latest.get(checkIn.day) ?? -Infinity)) {
        latest.set(checkIn.day, checkIn.at);
        values.set(checkIn.day, checkIn.value);
      }
    } else {
      values.set(checkIn.day, Math.max(0, (values.get(checkIn.day) ?? 0) + checkIn.value));
    }
  }
  return values;
}

export function isMet(habit: Habit, value: number | undefined): boolean {
  if (value === undefined) return false;
  if (habit.kind === 'count') return value >= Math.max(1, habit.target);
  if (habit.kind === 'check') return value >= 1;
  return Number.isFinite(value);
}

export function metDays(habit: Habit, checkIns: CheckIn[]): Set<string> {
  const met = new Set<string>();
  for (const [day, value] of dayValues(habit, checkIns)) if (isMet(habit, value)) met.add(day);
  return met;
}

/** Days met so far this week (Monday to today). */
export function metThisWeek(met: Set<string>, today = new Date()): number {
  let count = 0;
  for (const cursor = mondayOf(today); cursor <= today; cursor.setDate(cursor.getDate() + 1)) {
    if (met.has(toDateKey(cursor))) count += 1;
  }
  return count;
}

export function canEditDay(day: string, today = new Date()): boolean {
  const todayKey = toDateKey(today);
  const oldest = new Date(today.getFullYear(), today.getMonth(), today.getDate() - (EDITABLE_DAYS - 1));
  return day <= todayKey && day >= toDateKey(oldest);
}

/** The editable days, oldest first, ending today. */
export function editableDays(today = new Date()): string[] {
  const days: string[] = [];
  for (let offset = EDITABLE_DAYS - 1; offset >= 0; offset -= 1) {
    days.push(toDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset)));
  }
  return days;
}

/** "3 / 8 glasses", "Done", "7.5 hours". */
export function valueText(habit: Habit, value: number | undefined): string {
  if (habit.kind === 'check') return value && value >= 1 ? 'Done' : 'Not yet';
  if (habit.kind === 'count') return `${value ?? 0} / ${habit.target}${habit.unit ? ` ${habit.unit}` : ''}`;
  return value === undefined ? '—' : `${value}${habit.unit ? ` ${habit.unit}` : ''}`;
}

/** Habit ids that still exist, so check-ins of a deleted habit can be dropped. */
export function knownHabitIds(workspace: Workspace): Set<string> {
  return new Set(workspace.habits.map((habit) => habit.id));
}

export function weekdayShort(day: string): string {
  return dateFromKey(day).toLocaleDateString(undefined, { weekday: 'narrow' });
}
