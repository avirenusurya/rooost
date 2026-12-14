import { levelInfo, SKILL_STEP, type WorkEvent } from './xp';
import { activeSkills } from './skills';
import type { JournalEntry, Skill } from './types';

export const MIN_AXES = 3;
export const MAX_AXES = 8;
export const MAX_JOURNAL_TEXT = 10_000;
export const MAX_JOURNAL_ENTRIES = 3000;

export type RadarRange = 'year' | 'all';

export type Axis = { skill: Skill; xp: number; level: number; share: number };

export type Radar = { axes: Axis[]; hidden: number; empty: boolean };

/**
 * One axis per active skill, sized against your strongest, so the shape shows balance.
 * Past MAX_AXES only the strongest are drawn (in your own skill order, so the shape is stable).
 */
export function radar(skills: Skill[], events: WorkEvent[], range: RadarRange, year: number): Radar {
  const totals = new Map<string, number>();
  const prefix = String(year);
  for (const event of events) {
    if (range === 'year' && !event.day?.startsWith(prefix)) continue;
    if (event.skillIds.length === 0) continue;
    const share = event.xp / event.skillIds.length;
    for (const id of event.skillIds) totals.set(id, (totals.get(id) ?? 0) + share);
  }
  const active = activeSkills(skills);
  const strongest = new Set(
    [...active].sort((a, b) => (totals.get(b.id) ?? 0) - (totals.get(a.id) ?? 0)).slice(0, MAX_AXES).map((skill) => skill.id),
  );
  const shown = active.filter((skill) => strongest.has(skill.id));
  const max = Math.max(0, ...shown.map((skill) => totals.get(skill.id) ?? 0));
  return {
    axes: shown.map((skill) => {
      const xp = totals.get(skill.id) ?? 0;
      return { skill, xp, level: levelInfo(xp, SKILL_STEP).level, share: max > 0 ? xp / max : 0 };
    }),
    hidden: active.length - shown.length,
    empty: max === 0,
  };
}

/** "Ahead in Craft and Health; least time on Finance." Empty when there's nothing to compare. */
export function balanceText(axes: Axis[]): string {
  const withXp = axes.filter((axis) => axis.xp > 0);
  if (axes.length < MIN_AXES || withXp.length === 0) return '';
  const sorted = [...axes].sort((a, b) => b.xp - a.xp);
  const top = sorted.slice(0, 2).filter((axis) => axis.xp > 0);
  const bottom = sorted.slice(-1)[0];
  const names = (list: Axis[]) => list.map((axis) => axis.skill.name).join(' and ');
  return bottom && !top.includes(bottom)
    ? `Ahead in ${names(top)}; least time on ${bottom.skill.name}.`
    : `Ahead in ${names(top)}.`;
}

/** Points of a regular polygon, starting at the top and going clockwise. */
export function polygonPoint(index: number, count: number, radius: number, cx: number, cy: number): [number, number] {
  const angle = -Math.PI / 2 + (index * 2 * Math.PI) / count;
  return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
}

/** The day's entry, if there is one. Two devices may each have made one; the latest edit wins. */
export function entryForDay(journal: JournalEntry[], day: string): JournalEntry | null {
  let found: JournalEntry | null = null;
  for (const entry of journal) {
    if (entry.kind !== 'day' || entry.day !== day) continue;
    if (!found || entry.updatedAt > found.updatedAt) found = entry;
  }
  return found;
}

export function isBlank(entry: Pick<JournalEntry, 'text' | 'prompts' | 'rating'>): boolean {
  return !entry.text.trim() && !Object.values(entry.prompts).some((value) => value?.trim()) && entry.rating === undefined;
}

/** Days you wrote something, for the weekly streak. */
export function journalDays(journal: JournalEntry[]): Set<string> {
  return new Set(journal.filter((entry) => !isBlank(entry)).map((entry) => entry.day));
}
