import { describe, expect, it } from 'vitest';
import { carryOver, goalProgress, newGoal, paceText } from './goals';
import { at, card, run, session, skill, workspaceWith } from './testWorkspace';
import { mergeImport } from './transfer';
import type { Goal, Workspace } from './types';
import { workEvents } from './xp';

function progress(goal: Goal, workspace: Workspace, today: string) {
  return goalProgress(goal, workEvents(workspace), workspace, at(today));
}

const tasksGoal = (fields: Partial<Goal> = {}) =>
  newGoal({ id: 'g', title: 'Ship', metric: 'tasks', target: 10, year: 2026, startDay: '2026-01-01', ...fields });

describe('goal window', () => {
  it('counts only work from the start day (E50)', () => {
    const goal = tasksGoal({ startDay: '2026-06-01' });
    const workspace = workspaceWith([], [
      card('may', { goalIds: ['g'], doneAt: at('2026-05-20') }),
      card('june', { goalIds: ['g'], doneAt: at('2026-06-02') }),
    ]);
    expect(progress(goal, workspace, '2026-06-10').value).toBe(1);
  });

  it('starts new goals on the day they are made', () => {
    const goal = newGoal({ title: 'x', metric: 'tasks', target: 3 }, new Date(at('2026-06-15')));
    expect(goal.startDay).toBe('2026-06-15');
  });

  it('splits a session over New Year between the years (E51)', () => {
    const goal = newGoal({ id: 'g', title: 'h', metric: 'hours', target: 10, year: 2026, startDay: '2026-01-01' });
    const workspace = workspaceWith([card('a', { goalIds: ['g'] })], [], {
      sessions: [session('a', at('2025-12-31', 23), 120)],
    });
    expect(progress(goal, workspace, '2026-01-02').value).toBeCloseTo(1, 5);
  });

  it('measures pace from the start day, counting both ends', () => {
    const goal = tasksGoal({ startDay: '2026-12-22', target: 10 });
    const result = progress(goal, workspaceWith([]), '2026-12-26');
    expect(result.windowDays).toBe(10);
    expect(result.expected).toBeCloseTo(5);
    expect(paceText(goal, result, '2026-12-26')).toBe('5 tasks to catch up');
  });
});

describe('what counts', () => {
  it('counts a card once even when it matches by link, tag and skill (E54)', () => {
    const goal = tasksGoal({ sources: { tagIds: ['t'], skillIds: ['s'] } });
    const workspace = workspaceWith([], [card('a', { goalIds: ['g'], labelIds: ['t'], skillIds: ['s'], doneAt: at('2026-03-01') })], {
      skills: [skill('s')],
    });
    expect(progress(goal, workspace, '2026-03-02').value).toBe(1);
  });

  it('stops counting a card that leaves Done (E52) and keeps a deleted one (E53)', () => {
    const goal = tasksGoal();
    const finished = card('a', { goalIds: ['g'], doneAt: at('2026-03-01') });
    const workspace = workspaceWith([], [finished]);
    const reopened = run(workspace, {
      type: 'board',
      boardId: 'b',
      action: { type: 'moveCard', cardId: 'a', toColumnId: 'todo', index: 0, at: at('2026-03-02') },
    });
    expect(progress(goal, reopened, '2026-03-03').value).toBe(0);
    const deleted = run(workspace, { type: 'board', boardId: 'b', action: { type: 'deleteCard', id: 'a' } });
    expect(progress(goal, deleted, '2026-03-03').value).toBe(1);
  });

  it('adds manual entries and finished tagged cards (E70, E71)', () => {
    const goal = newGoal({
      id: 'g',
      title: 'Books',
      metric: 'manual',
      target: 24,
      year: 2026,
      startDay: '2026-01-01',
      perCard: 1,
      sources: { tagIds: ['reading'], skillIds: [] },
      entries: [
        { id: 'e1', day: '2026-02-01', amount: 2 },
        { id: 'e2', day: '2026-02-03', amount: -1 },
      ],
    });
    const workspace = workspaceWith([], [card('dune', { labelIds: ['reading'], doneAt: at('2026-03-01') })]);
    expect(progress(goal, workspace, '2026-03-05').value).toBe(2);
  });

  it('never shows less than zero (E61)', () => {
    const goal = newGoal({
      id: 'g', title: 'x', metric: 'manual', target: 5, year: 2026, startDay: '2026-01-01',
      entries: [{ id: 'e', day: '2026-02-01', amount: -3 }],
    });
    expect(progress(goal, workspaceWith([]), '2026-03-01').value).toBe(0);
  });

  it('notices when nothing can count', () => {
    expect(progress(tasksGoal(), workspaceWith([]), '2026-03-01').nothingCounts).toBe(true);
  });

  it('counts only the share of XP from its own skills', () => {
    const goal = newGoal({ id: 'g', title: 'x', metric: 'xp', target: 100, year: 2026, startDay: '2026-01-01', sources: { tagIds: [], skillIds: ['s1'] } });
    const workspace = workspaceWith([card('a', { skillIds: ['s1', 's2'] })], [], {
      skills: [skill('s1'), skill('s2')],
      sessions: [session('a', at('2026-03-01'), 60)],
    });
    expect(progress(goal, workspace, '2026-03-02').value).toBe(30);
  });
});

describe('carry over (E56, E73)', () => {
  it('copies goals to January 1 and relinks only unfinished cards', () => {
    const goal = tasksGoal();
    const workspace = workspaceWith([card('open', { goalIds: ['g'] })], [card('done', { goalIds: ['g'] })], {
      goals: [goal],
    });
    const { goals, relink } = carryOver(workspace.goals, 2026);
    expect(goals[0]).toMatchObject({ year: 2027, startDay: '2027-01-01', entries: [], celebrated: false });
    const next = run(workspace, { type: 'carryOverGoals', goals, relink });
    expect(next.boards[0].cards.open.goalIds).toEqual([goals[0].id]);
    expect(next.boards[0].cards.done.goalIds).toEqual(['g']);
  });
});

describe('deleting a goal (E58)', () => {
  it('unlinks its cards', () => {
    const workspace = workspaceWith([card('a', { goalIds: ['g'] })], [], { goals: [tasksGoal()] });
    const next = run(workspace, { type: 'deleteGoal', id: 'g' });
    expect(next.goals).toHaveLength(0);
    expect(next.boards[0].cards.a.goalIds).toEqual([]);
  });
});

describe('merging (E31, E66)', () => {
  it('folds skills by name and keeps same-titled goals apart', () => {
    const mine = workspaceWith([card('a')], [], { skills: [skill('health-mine', { name: 'Health' })], goals: [tasksGoal()] });
    const theirs = workspaceWith([card('b', { skillIds: ['health-theirs'] })], [], {
      skills: [skill('health-theirs', { name: 'health' })],
      goals: [tasksGoal({ id: 'g2' })],
    });
    theirs.boards[0] = { ...theirs.boards[0], id: 'b2', title: 'Other' };
    const merged = mergeImport(mine, theirs).workspace;
    expect(merged.skills.map((item) => item.id)).toEqual(['health-mine']);
    const imported = merged.boards.find((board) => board.title === 'Other')!;
    expect(Object.values(imported.cards)[0].skillIds).toEqual(['health-mine']);
    expect(merged.goals.map((goal) => goal.id)).toEqual(['g', 'g2']);
  });
});
