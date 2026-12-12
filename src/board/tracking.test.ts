import { describe, expect, it } from 'vitest';
import { activeDaysOf, consistency, isRestDay } from './consistency';
import { canEditDay, dayValues, isMet, metDays } from './habits';
import { atTime, checkManual, FREE_BOARD_ID, manualSession } from './manual';
import { at, card, run, session, skill, workspaceWith } from './testWorkspace';
import { mergeImport, type ImportData } from './transfer';
import { defaultRest, type CheckIn, type Habit, type RestSettings } from './types';
import { compare, computeXp } from './xp';

const habit = (id: string, fields: Partial<Habit> = {}): Habit => ({
  id,
  name: id,
  kind: 'check',
  target: 1,
  perWeek: 5,
  createdAt: at('2026-01-01'),
  ...fields,
});
let n = 0;
const tap = (habitId: string, day: string, value = 1, when = at(day)): CheckIn => ({
  id: `c${(n += 1)}`,
  habitId,
  day,
  value,
  at: when,
});

describe('manual time (A1)', () => {
  const now = at('2026-03-10', 18);

  it('refuses the future, backwards ranges, tiny and huge entries', () => {
    expect(checkManual(at('2026-03-10', 17), at('2026-03-10', 19), now, []).error).toMatch(/hasn’t happened/);
    expect(checkManual(at('2026-03-10', 12), at('2026-03-10', 11), now, []).error).toMatch(/after the start/);
    expect(checkManual(at('2026-03-10', 12), at('2026-03-10', 12) + 30_000, now, []).error).toMatch(/1 minute/);
    expect(checkManual(at('2026-03-08', 9), at('2026-03-09', 10), now, []).error).toMatch(/24 hours/);
    expect(checkManual(at('2026-03-10', 9), at('2026-03-10', 10), now, []).error).toBeNull();
  });

  it('allows overlaps but reports them, ignoring the session being edited', () => {
    const existing = session('a', at('2026-03-10', 9), 60);
    const check = checkManual(at('2026-03-10', 9) + 30 * 60_000, at('2026-03-10', 11), now, [existing]);
    expect(check).toEqual({ error: null, overlapSeconds: 1800 });
    expect(checkManual(existing.startedAt, existing.endedAt, now, [existing], existing.id).overlapSeconds).toBe(0);
  });

  it('snapshots the card like a timer would, and counts toward XP', () => {
    const workspace = workspaceWith([card('a', { skillIds: ['craft'], labelIds: ['t'] })], [], { skills: [skill('craft')] });
    const logged = manualSession(workspace, { kind: 'card', cardId: 'a' }, at('2026-03-10', 9), at('2026-03-10', 10))!;
    expect(logged).toMatchObject({ cardId: 'a', boardId: 'b', seconds: 3600, manual: true, skillIds: ['craft'], labelIds: ['t'] });
    const after = run(workspace, { type: 'addSession', session: logged });
    expect(computeXp(after).bySkill.get('craft')).toBe(60);
  });

  it('logs card-less time to skills and tags (A3)', () => {
    const workspace = workspaceWith([], [], { skills: [skill('music')] });
    const free = manualSession(
      workspace,
      { kind: 'free', title: '  Guitar  ', skillIds: ['music'], labelIds: [] },
      at('2026-03-10', 9),
      at('2026-03-10', 9) + 30 * 60_000,
    )!;
    expect(free).toMatchObject({ boardId: FREE_BOARD_ID, cardTitle: 'Guitar', free: true });
    expect(free.cardId).not.toBe('');
    expect(computeXp(run(workspace, { type: 'addSession', session: free })).bySkill.get('music')).toBe(30);
    expect(manualSession(workspace, { kind: 'free', title: '   ', skillIds: [], labelIds: [] }, 0, 60_000)).toBeNull();
  });

  it('edits keep the id and mark the session manual', () => {
    const original = session('a', at('2026-03-10', 9), 60);
    const workspace = run(workspaceWith([card('a')], [], { sessions: [original] }), {
      type: 'updateSession',
      id: original.id,
      patch: { startedAt: original.startedAt, endedAt: original.startedAt + 1_800_000, seconds: 1800 },
    });
    expect(workspace.sessions).toEqual([{ ...original, endedAt: original.startedAt + 1_800_000, seconds: 1800, manual: true }]);
  });

  it('reads HH:MM as local time on the day', () => {
    expect(new Date(atTime('2026-03-10', '09:30')).getHours()).toBe(9);
    expect(new Date(atTime('2026-03-10', '09:30')).getMinutes()).toBe(30);
  });
});

describe('habits (A4)', () => {
  it('sums taps for counts, keeps the latest number, and never goes below zero', () => {
    const water = habit('water', { kind: 'count', target: 3 });
    const sleep = habit('sleep', { kind: 'number' });
    const checkIns = [
      tap('water', '2026-03-10', 2),
      tap('water', '2026-03-10', 1),
      tap('water', '2026-03-11', 1),
      tap('water', '2026-03-11', -5),
      tap('sleep', '2026-03-10', 7, at('2026-03-10', 8)),
      tap('sleep', '2026-03-10', 6.5, at('2026-03-10', 9)),
    ];
    expect(dayValues(water, checkIns).get('2026-03-10')).toBe(3);
    expect(dayValues(water, checkIns).get('2026-03-11')).toBe(0);
    expect(dayValues(sleep, checkIns).get('2026-03-10')).toBe(6.5);
    expect([...metDays(water, checkIns)]).toEqual(['2026-03-10']);
    expect(isMet(sleep, 0)).toBe(true);
    expect(isMet(habit('c'), 0)).toBe(false);
  });

  it('earns a small XP once per met day, for its skill', () => {
    const workspace = workspaceWith([], [], {
      skills: [skill('health')],
      habits: [habit('meditate', { skillId: 'health' })],
      checkIns: [tap('meditate', '2026-03-10'), tap('meditate', '2026-03-10'), tap('meditate', '2026-03-11')],
    });
    const xp = computeXp(workspace);
    expect(xp.bySkill.get('health')).toBe(10);
    // Habits are not tasks: they don't inflate task counts or comparisons.
    expect(xp.tasksBySkill.get('health')).toBeUndefined();
    expect(compare(xp.events, new Date(at('2026-03-11'))).monthTasks).toBe(0);
  });

  it('a habit whose skill was deleted still counts toward the overall total', () => {
    const workspace = workspaceWith([], [], { habits: [habit('h', { skillId: 'gone' })], checkIns: [tap('h', '2026-03-10')] });
    expect(computeXp(workspace)).toMatchObject({ total: 5, unlinkedXp: 5 });
  });

  it('deleting a habit removes its check-ins, and check-ins for unknown habits are refused', () => {
    let workspace = workspaceWith([], [], { habits: [habit('h')], checkIns: [tap('h', '2026-03-10')] });
    workspace = run(workspace, { type: 'addCheckIn', checkIn: tap('nope', '2026-03-10') });
    expect(workspace.checkIns).toHaveLength(1);
    workspace = run(workspace, { type: 'deleteHabit', id: 'h' });
    expect(workspace.checkIns).toEqual([]);
    expect(computeXp(workspace).total).toBe(0);
  });

  it('only the last 7 days can be filled in', () => {
    const today = new Date(at('2026-03-10'));
    expect(canEditDay('2026-03-10', today)).toBe(true);
    expect(canEditDay('2026-03-04', today)).toBe(true);
    expect(canEditDay('2026-03-03', today)).toBe(false);
    expect(canEditDay('2026-03-11', today)).toBe(false);
  });
});

/** Active days given as offsets from Monday 2026-03-02 (week 0). */
function daysFrom(...offsets: number[]): Set<string> {
  return new Set(
    offsets.map((offset) => {
      const date = new Date(2026, 2, 2 + offset);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    }),
  );
}
const week = (index: number, ...days: number[]) => days.map((day) => index * 7 + day);
const rest = (fields: Partial<RestSettings> = {}): RestSettings => ({ ...defaultRest(), ...fields });

describe('weekly consistency (B1, B8)', () => {
  it('counts good weeks and earns a token every two', () => {
    const active = daysFrom(...week(0, 0, 1, 2), ...week(1, 0, 1, 2), ...week(2, 0, 1, 2));
    const result = consistency(active, rest(), new Date(2026, 2, 22));
    expect(result.weeks.map((item) => item.status)).toEqual(['good', 'good', 'good']);
    expect(result).toMatchObject({ streak: 3, tokens: 1, towardToken: 1 });
  });

  it('a missed week spends a token and the streak carries on', () => {
    const active = daysFrom(...week(0, 0, 1, 2), ...week(1, 0, 1, 2), ...week(3, 0, 1, 2));
    const result = consistency(active, rest(), new Date(2026, 2, 29));
    expect(result.weeks.map((item) => item.status)).toEqual(['good', 'good', 'covered', 'good']);
    expect(result).toMatchObject({ streak: 4, tokens: 0, freshStart: false });
  });

  it('without a token the streak resets as a fresh start, and best is kept', () => {
    const active = daysFrom(...week(0, 0, 1, 2), ...week(2, 0));
    const result = consistency(active, rest(), new Date(2026, 2, 16));
    expect(result.weeks.map((item) => item.status)).toEqual(['good', 'missed', 'current']);
    expect(result).toMatchObject({ streak: 0, best: 1, freshStart: true });
  });

  it('never counts the current week as missed before it ends', () => {
    const result = consistency(daysFrom(0), rest(), new Date(2026, 2, 3));
    expect(result.weeks[0].status).toBe('current');
    expect(result.streak).toBe(0);
  });

  it('rest days lower what a week needs, and a week of rest is neutral', () => {
    const weekends = rest({ weekdays: [0, 6], weeklyTarget: 6 });
    expect(isRestDay('2026-03-07', weekends)).toBe(true);
    const fiveWeekdays = daysFrom(...week(0, 0, 1, 2, 3, 4));
    expect(consistency(fiveWeekdays, weekends, new Date(2026, 2, 9)).weeks[0]).toMatchObject({ needed: 5, status: 'good' });

    const holiday = rest({ days: [...daysFrom(...week(1, 0, 1, 2, 3, 4, 5, 6))] });
    const result = consistency(daysFrom(...week(0, 0, 1, 2), ...week(2, 0, 1, 2)), holiday, new Date(2026, 2, 22));
    expect(result.weeks.map((item) => item.status)).toEqual(['good', 'rest', 'good']);
    expect(result.streak).toBe(2);
  });

  it('activity on a rest day still counts', () => {
    const result = consistency(daysFrom(...week(0, 5, 6)), rest({ weekdays: [0, 6], weeklyTarget: 2 }), new Date(2026, 2, 9));
    expect(result.weeks[0].status).toBe('good');
  });

  it('is empty with no activity, and active days include habits, time and finished cards', () => {
    expect(consistency(new Set(), rest())).toMatchObject({ streak: 0, weeks: [] });
    const workspace = workspaceWith([], [card('done', { doneAt: at('2026-03-03') })], {
      sessions: [session('x', at('2026-03-02'), 30)],
      habits: [habit('h')],
      checkIns: [tap('h', '2026-03-04')],
    });
    expect([...activeDaysOf(computeXp(workspace).events)].sort()).toEqual(['2026-03-02', '2026-03-03', '2026-03-04']);
  });
});

describe('importing habits', () => {
  const empty: ImportData = { boards: [], sessions: [], labels: [], skills: [], goals: [], finishedArchive: [], habits: [], checkIns: [], rest: null, profile: null, journal: [] };

  it('folds a same-named habit into yours and adds each check-in once', () => {
    const workspace = workspaceWith([], [], { habits: [habit('mine', { name: 'Water' })], checkIns: [tap('mine', '2026-03-01')] });
    const incoming: ImportData = {
      ...empty,
      habits: [habit('theirs', { name: 'water ' }), habit('new', { name: 'Run' })],
      checkIns: [{ ...workspace.checkIns[0] }, tap('theirs', '2026-03-02'), tap('new', '2026-03-02')],
      rest: { weekdays: [6], days: ['2026-12-25'], weeklyTarget: 7 },
    };
    const merged = mergeImport(workspace, incoming).workspace;
    expect(merged.habits.map((item) => item.id)).toEqual(['mine', 'new']);
    expect(merged.checkIns.map((item) => item.habitId)).toEqual(['mine', 'mine', 'new']);
    // Your own rest settings win; only days off are added.
    expect(merged.rest).toEqual({ weekdays: [], days: ['2026-12-25'], weeklyTarget: 3 });
  });
});
