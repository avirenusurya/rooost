import { describe, expect, it } from 'vitest';
import { at, card, run, session, skill, workspaceWith } from './testWorkspace';
import { changeText, compare, computeXp, growth, levelInfo, QUICK_TASKS_PER_DAY, TASK_XP, xpByWeek } from './xp';

const move = (cardId: string, toColumnId: string, when = at('2026-03-02')) =>
  ({ type: 'board', boardId: 'b', action: { type: 'moveCard', cardId, toColumnId, index: 0, at: when } }) as const;

describe('levels', () => {
  it('follows 50 · L · (L + 1)', () => {
    expect(levelInfo(0).level).toBe(0);
    expect(levelInfo(99.9).level).toBe(0);
    expect(levelInfo(100).level).toBe(1);
    expect(levelInfo(299).level).toBe(1);
    expect(levelInfo(300).level).toBe(2);
    expect(levelInfo(5500).level).toBe(10);
    expect(levelInfo(150, 50)).toMatchObject({ level: 1, into: 50, span: 200, next: 300 });
  });

  it('never goes below zero', () => {
    expect(levelInfo(-5).level).toBe(0);
  });
});

describe('completion XP', () => {
  const health = skill('health');

  it('counts a card once however often it goes in and out of Done (E1)', () => {
    let workspace = workspaceWith([card('a', { skillIds: ['health'] })], [], { skills: [health] });
    workspace = run(workspace, move('a', 'done'), move('a', 'todo'), move('a', 'done'));
    expect(computeXp(workspace).bySkill.get('health')).toBe(TASK_XP);
  });

  it('takes the XP back when a card leaves Done (E3)', () => {
    let workspace = workspaceWith([card('a', { skillIds: ['health'] })], [], { skills: [health] });
    workspace = run(workspace, move('a', 'done'), move('a', 'todo'));
    expect(computeXp(workspace).total).toBe(0);
  });

  it('keeps the XP of finished cards that are deleted or cleared (E4)', () => {
    const finished = card('a', { skillIds: ['health'], doneAt: at('2026-03-01') });
    const workspace = workspaceWith([], [finished], { skills: [health] });
    const cleared = run(workspace, { type: 'board', boardId: 'b', action: { type: 'clearDone' } });
    expect(cleared.finishedArchive).toHaveLength(1);
    expect(computeXp(cleared).bySkill.get('health')).toBe(TASK_XP);

    const deleted = run(workspace, { type: 'board', boardId: 'b', action: { type: 'deleteCard', id: 'a' } });
    expect(computeXp(deleted).bySkill.get('health')).toBe(TASK_XP);
  });

  it("doesn't archive a card that was still in progress", () => {
    const workspace = workspaceWith([card('a')]);
    const deleted = run(workspace, { type: 'board', boardId: 'b', action: { type: 'deleteCard', id: 'a' } });
    expect(deleted.finishedArchive).toHaveLength(0);
  });

  it('adds checklist XP, capped', () => {
    const items = Array.from({ length: 30 }, (_, index) => ({ id: `i${index}`, text: 'x', done: true }));
    const workspace = workspaceWith([], [card('a', { checklist: items, doneAt: at('2026-03-01') })]);
    expect(computeXp(workspace).total).toBe(TASK_XP + 20);
  });

  it('stops paying for quick cards past the daily allowance (E7)', () => {
    const quick = Array.from({ length: QUICK_TASKS_PER_DAY + 3 }, (_, index) =>
      card(`q${index}`, { doneAt: at('2026-03-01') + index }),
    );
    const model = computeXp(workspaceWith([], quick));
    expect(model.total).toBe(QUICK_TASKS_PER_DAY * TASK_XP);
    expect(model.events.filter((event) => event.capped)).toHaveLength(3);
  });

  it('follows the card when its skills change (E8)', () => {
    const workspace = workspaceWith([], [card('a', { skillIds: ['health'], doneAt: at('2026-03-01') })], {
      skills: [health, skill('mind')],
    });
    const changed = run(workspace, {
      type: 'board',
      boardId: 'b',
      action: { type: 'updateCard', id: 'a', patch: { skillIds: ['mind'] } },
    });
    const model = computeXp(changed);
    expect(model.bySkill.get('health')).toBeUndefined();
    expect(model.bySkill.get('mind')).toBe(TASK_XP);
  });

  it('counts an imported card that is also in the archive only once (E32)', () => {
    const finished = card('a', { doneAt: at('2026-03-01') });
    const workspace = workspaceWith([], [finished], {
      finishedArchive: [
        { cardId: 'a', boardId: 'b', cardTitle: 'a', boardTitle: 'B', skillIds: [], labelIds: [], goalIds: [], checkedItems: 0 },
      ],
    });
    expect(computeXp(workspace).total).toBe(TASK_XP);
  });
});

describe('time XP', () => {
  it('earns 1 XP a minute, split evenly across skills', () => {
    const workspace = workspaceWith([card('a', { skillIds: ['health', 'mind'] })], [], {
      skills: [skill('health'), skill('mind')],
      sessions: [session('a', at('2026-03-01'), 60)],
    });
    const model = computeXp(workspace);
    expect(model.total).toBe(60);
    expect(model.bySkill.get('health')).toBe(30);
    expect(model.bySkill.get('mind')).toBe(30);
  });

  it('counts skills that come from tags, also for deleted cards through their tag snapshot (E14)', () => {
    const study = skill('study', { tagIds: ['tag-study'] });
    const workspace = workspaceWith([], [], {
      skills: [study],
      sessions: [session('gone', at('2026-03-01'), 30, { labelIds: ['tag-study'] })],
    });
    expect(computeXp(workspace).bySkill.get('study')).toBe(30);
  });

  it('keeps unlinked work in the overall total', () => {
    const workspace = workspaceWith([card('a')], [], { sessions: [session('a', at('2026-03-01'), 30)] });
    const model = computeXp(workspace);
    expect(model.total).toBe(30);
    expect(model.unlinkedXp).toBe(30);
  });

  it('forgets a deleted skill but keeps an archived one (E15, E16)', () => {
    const base = workspaceWith([card('a', { skillIds: ['health'] })], [], {
      skills: [skill('health')],
      sessions: [session('a', at('2026-03-01'), 30)],
    });
    const archived = run(base, { type: 'updateSkill', id: 'health', patch: { archived: true } });
    expect(computeXp(archived).bySkill.get('health')).toBe(30);
    const deleted = run(base, { type: 'deleteSkill', id: 'health' });
    expect(computeXp(deleted).bySkill.get('health')).toBeUndefined();
    expect(deleted.boards[0].cards.a.skillIds).toEqual([]);
  });
});

describe('board default skills', () => {
  it('are copied onto new cards only (E23)', () => {
    let workspace = workspaceWith([card('old')], [], { skills: [skill('health')] });
    workspace = run(workspace, { type: 'board', boardId: 'b', action: { type: 'setDefaultSkills', skillIds: ['health'] } });
    workspace = run(workspace, {
      type: 'board',
      boardId: 'b',
      action: { type: 'addCard', columnId: 'todo', card: card('new'), at: 0 },
    });
    expect(workspace.boards[0].cards.new.skillIds).toEqual(['health']);
    expect(workspace.boards[0].cards.old.skillIds).toBeUndefined();
  });
});

describe('charts', () => {
  const workspace = workspaceWith([card('a', { skillIds: ['health'] })], [], {
    skills: [skill('health')],
    sessions: [session('a', at('2026-03-02'), 60), session('a', at('2026-03-10'), 30)],
  });
  const events = computeXp(workspace).events;

  it('puts XP in Monday-start weeks', () => {
    const weeks = xpByWeek(events, 3, new Date(at('2026-03-11')));
    expect(weeks.map((week) => Math.round(week.total))).toEqual([0, 60, 30]);
  });

  it('grows cumulatively', () => {
    const result = growth(events, ['health'], '3m', new Date(at('2026-03-11')));
    const values = result.series.get('health')!;
    expect(values[values.length - 1]).toBe(90);
    expect(Math.max(...values)).toBe(90);
  });

  it('compares this week with last week up to the same day (E43)', () => {
    expect(compare(events, new Date(at('2026-03-10'))).weekSeconds).toBe(1800);
    expect(changeText(5, 0)).toBe('new');
    expect(changeText(0, 0)).toBeNull();
    expect(changeText(12, 10)).toBe('+20%');
  });
});
