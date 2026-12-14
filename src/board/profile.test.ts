import { describe, expect, it } from 'vitest';
import { goalProgress } from './goals';
import { MAX_HABITS } from './habits';
import { balanceText, entryForDay, journalDays, radar } from './profile';
import { MAX_SKILLS } from './skills';
import { at, run, session, skill, workspaceWith } from './testWorkspace';
import { mergeImport, type ImportData } from './transfer';
import type { Habit, JournalEntry } from './types';
import { computeXp } from './xp';
import { LIFE_AREAS, planYear, yearToPlan, type AreaChoice } from './yearPlan';

const area = (id: string, fields: Partial<AreaChoice> = {}): AreaChoice => {
  const found = LIFE_AREAS.find((item) => item.id === id)!;
  return { area: found, goal: true, goalTarget: found.goal.target, habits: found.habits.map((habit) => habit.name), ...fields };
};
const today = new Date(at('2026-12-20'));

describe('planning a year', () => {
  it('makes a skill, a goal and habits per area, all linked, with the target in the title', () => {
    const plan = planYear(workspaceWith([]), [area('study', { goalTarget: 250 }), area('health')], 2027, { word: 'Steady' }, today);
    expect(plan.skills.map((item) => item.name)).toEqual(['Study', 'Health']);
    expect(plan.goals.map((item) => item.title)).toEqual(['250 hours of study', 'Move 150 days']);
    expect(plan.goals[0]).toMatchObject({ year: 2027, startDay: '2027-01-01', metric: 'hours', target: 250 });
    expect(plan.goals[0].sources.skillIds).toEqual([plan.skills[0].id]);
    // Manual goals count logged entries, not every card in the area.
    expect(plan.goals[1].sources.skillIds).toEqual([]);
    expect(plan.habits.map((item) => [item.name, item.skillId])).toEqual([
      ['Review flashcards', plan.skills[0].id],
      ['Walk', plan.skills[1].id],
      ['Water', plan.skills[1].id],
    ]);
    expect(plan.profile).toEqual({ word: 'Steady' });
  });

  it('reuses what you already have, by name, and never duplicates', () => {
    const water: Habit = { id: 'w', name: 'water', kind: 'count', target: 8, perWeek: 7, createdAt: 0 };
    const workspace = workspaceWith([], [], { skills: [skill('h', { name: 'health', archived: true })], habits: [water] });
    const plan = planYear(workspace, [area('health')], 2027, {}, today);
    expect(plan.skills).toEqual([]);
    expect(plan.habits.map((item) => item.name)).toEqual(['Walk']);
    expect(plan.habits[0].skillId).toBe('h');
    expect(plan.rows.filter((row) => row.status === 'have').map((row) => row.name)).toEqual(['Health', 'Water']);
    // Planning twice in a row (two areas both offering Meditate, say) still makes one.
    expect(planYear(workspaceWith([]), [area('mind'), area('mind')], 2027, {}, today).habits.map((item) => item.name)).toEqual([
      'Meditate',
      'Read',
    ]);
  });

  it('reports what doesn’t fit instead of going past a limit', () => {
    const skills = Array.from({ length: MAX_SKILLS }, (_, index) => skill(`s${index}`));
    const habits: Habit[] = Array.from({ length: MAX_HABITS - 1 }, (_, index) => ({
      id: `h${index}`, name: `h${index}`, kind: 'check', target: 1, perWeek: 3, createdAt: 0,
    }));
    const plan = planYear(workspaceWith([], [], { skills, habits }), [area('study'), area('health')], 2027, {}, today);
    expect(plan.skills).toEqual([]);
    // The hours goal needs its skill, so it can't be made either. The manual one can.
    expect(plan.goals.map((item) => item.title)).toEqual(['Move 150 days']);
    expect(plan.habits).toHaveLength(1);
    expect(plan.rows.filter((row) => row.status === 'limit').map((row) => row.name)).toEqual([
      'Study', '300 hours of study', 'Health', 'Walk', 'Water',
    ]);
    expect(plan.habits.map((item) => item.name)).toEqual(['Review flashcards']);
  });

  it('applies as one change that undo can take back, and the new goals count work', () => {
    const plan = planYear(workspaceWith([]), [area('study')], 2026, { word: 'Bold' }, new Date(at('2026-06-01')));
    let workspace = run(workspaceWith([]), { type: 'applyYearPlan', ...plan });
    expect(workspace.profile.word).toBe('Bold');
    workspace = run(workspace, { type: 'applyYearPlan', ...plan });
    expect(workspace.skills).toHaveLength(1);
    workspace = { ...workspace, sessions: [session('x', at('2026-06-02'), 120, { skillIds: [plan.skills[0].id] })] };
    expect(goalProgress(workspace.goals[0], computeXp(workspace).events, workspace, at('2026-06-03')).value).toBe(2);
  });

  it('plans next year from December', () => {
    expect(yearToPlan(new Date(2026, 11, 1))).toBe(2027);
    expect(yearToPlan(new Date(2026, 10, 30))).toBe(2026);
  });
});

describe('the hexagon', () => {
  const skills = ['a', 'b', 'c', 'd'].map((id) => skill(id, { name: id.toUpperCase() }));
  const workspace = workspaceWith([], [], {
    skills,
    sessions: [
      session('x', at('2026-03-01'), 100, { skillIds: ['a'] }),
      session('y', at('2026-03-02'), 50, { skillIds: ['b'] }),
      session('z', at('2025-03-02'), 400, { skillIds: ['c'] }),
    ],
  });
  const events = computeXp(workspace).events;

  it('sizes each area against the strongest, for this year or all time', () => {
    const year = radar(skills, events, 'year', 2026);
    expect(year.axes.map((axis) => [axis.skill.id, axis.share])).toEqual([['a', 1], ['b', 0.5], ['c', 0], ['d', 0]]);
    expect(radar(skills, events, 'all', 2026).axes.find((axis) => axis.skill.id === 'c')!.share).toBe(1);
    expect(balanceText(year.axes)).toBe('Ahead in A and B; least time on D.');
  });

  it('keeps the top 8 in your own order, and says when it is empty', () => {
    const many = Array.from({ length: 10 }, (_, index) => skill(`k${index}`));
    const busy = [session('q', at('2026-03-01'), 10, { skillIds: ['k9'] })];
    const shape = radar(many, computeXp(workspaceWith([], [], { skills: many, sessions: busy })).events, 'year', 2026);
    expect(shape.axes).toHaveLength(8);
    expect(shape.hidden).toBe(2);
    expect(shape.axes[shape.axes.length - 1].skill.id).toBe('k9');
    expect(radar(skills, [], 'year', 2026).empty).toBe(true);
  });
});

describe('the journal', () => {
  const entry = (id: string, day: string, fields: Partial<JournalEntry> = {}): JournalEntry => ({
    id, day, kind: 'day', text: '', prompts: {}, updatedAt: at(day), ...fields,
  });

  it('a day’s latest entry wins, and blank ones don’t count as written', () => {
    const journal = [entry('a', '2026-03-01', { text: 'old' }), entry('b', '2026-03-01', { text: 'new', updatedAt: at('2026-03-01', 20) }), entry('c', '2026-03-02')];
    expect(entryForDay(journal, '2026-03-01')!.id).toBe('b');
    expect([...journalDays(journal)]).toEqual(['2026-03-01']);
  });

  it('saving updates in place, and import adds only new entries and keeps your profile', () => {
    let workspace = run(workspaceWith([]), { type: 'saveJournal', entry: entry('a', '2026-03-01', { text: 'one' }) });
    workspace = run(workspace, { type: 'saveJournal', entry: entry('a', '2026-03-01', { text: 'two' }) });
    expect(workspace.journal.map((item) => item.text)).toEqual(['two']);
    workspace = run(workspace, { type: 'setProfile', patch: { name: 'Me' } });
    const incoming: ImportData = {
      boards: [], sessions: [], labels: [], skills: [], goals: [], finishedArchive: [], habits: [], checkIns: [], rest: null,
      profile: { name: 'Them', emoji: '🐙', bio: '', word: '', intention: '' },
      journal: [entry('a', '2026-03-01', { text: 'theirs' }), entry('z', '2026-03-05', { text: 'new' })],
    };
    const merged = mergeImport(workspace, incoming).workspace;
    expect(merged.journal.map((item) => item.text)).toEqual(['two', 'new']);
    expect(merged.profile.name).toBe('Me');
  });
});
