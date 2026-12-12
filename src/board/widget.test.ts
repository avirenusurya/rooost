import { describe, expect, it } from 'vitest';
import { at, card, run, session, workspaceWith } from './testWorkspace';
import type { Habit, Workspace } from './types';
import { planWidgetAction, readWidgetAction, widgetSummary, withPending, type WidgetAction } from './widget';
import { computeXp } from './xp';

const now = at('2026-03-10', 15);
const habit: Habit = { id: 'water', name: 'Water', kind: 'count', target: 3, perWeek: 7, createdAt: at('2026-01-01') };

/** Applies a request the way the app does, returning the new workspace. */
function apply(workspace: Workspace, action: WidgetAction): Workspace {
  const plan = planWidgetAction(workspace, action);
  if ('skip' in plan) throw new Error(`skipped: ${plan.skip}`);
  return run(workspace, ...plan.actions);
}

describe('reading widget requests', () => {
  const base = { id: 'r1', at: now - 1000 };

  it('accepts each known kind with valid fields', () => {
    expect(readWidgetAction({ ...base, type: 'addCard', boardId: 'b', title: ' Call bank ', due: '2026-03-12' }, now)).toMatchObject({
      title: 'Call bank',
    });
    expect(readWidgetAction({ ...base, type: 'stopTimer' }, now)).toEqual({ ...base, type: 'stopTimer' });
    expect(readWidgetAction({ ...base, type: 'checkIn', habitId: 'h', day: '2026-03-10', value: 1 }, now)).not.toBeNull();
  });

  it('drops anything odd: unknown kinds, bad dates, empty or huge text, future or ancient taps', () => {
    expect(readWidgetAction({ ...base, type: 'deleteBoard', id: 'b' }, now)).toBeNull();
    expect(readWidgetAction({ ...base, type: 'setDue', cardId: 'a', due: 'tomorrow' }, now)).toBeNull();
    expect(readWidgetAction({ ...base, type: 'addCard', boardId: 'b', title: '   ', due: null }, now)).toBeNull();
    expect(readWidgetAction({ ...base, type: 'addNote', cardId: 'a', text: 'x'.repeat(5000) }, now)).toBeNull();
    expect(readWidgetAction({ ...base, at: now + 3600_000, type: 'stopTimer' }, now)).toBeNull();
    expect(readWidgetAction({ ...base, at: now - 90 * 86400_000, type: 'stopTimer' }, now)).toBeNull();
    expect(readWidgetAction({ ...base, type: 'checkIn', habitId: 'h', day: '2026-03-10', value: Infinity }, now)).toBeNull();
    expect(readWidgetAction(null, now)).toBeNull();
    expect(readWidgetAction('addCard', now)).toBeNull();
  });
});

describe('applying widget requests', () => {
  it('adds a card to the first column, and a second copy of the request does nothing', () => {
    const add: WidgetAction = { type: 'addCard', id: 'new', at: now, boardId: 'b', title: 'Call bank', due: '2026-03-12' };
    const once = apply(workspaceWith([card('a')]), add);
    expect(once.boards[0].columns[0].cardIds).toEqual(['a', 'new']);
    expect(once.boards[0].cards.new).toMatchObject({ title: 'Call bank', due: '2026-03-12' });
    expect(planWidgetAction(once, add)).toEqual({ actions: [] });
  });

  it('falls back to the first board when the board is gone', () => {
    const workspace = apply(workspaceWith([]), { type: 'addCard', id: 'n', at: now, boardId: 'deleted', title: 'X', due: null });
    expect(workspace.boards[0].cards.n).toBeDefined();
  });

  it('appends dated notes once, and keeps what was there', () => {
    const note: WidgetAction = { type: 'addNote', id: 'n1', at: now, cardId: 'a', text: 'Ring after 3' };
    const after = apply(workspaceWith([card('a', { description: 'Old notes' })]), note);
    expect(after.boards[0].cards.a.description).toBe('Old notes\n\n2026-03-10: Ring after 3');
    expect(planWidgetAction(after, note)).toEqual({ actions: [] });
  });

  it('sets and clears deadlines, marks cards done, and skips cards that were deleted', () => {
    let workspace = apply(workspaceWith([card('a')]), { type: 'setDue', id: 'd1', at: now, cardId: 'a', due: '2026-04-01' });
    expect(workspace.boards[0].cards.a.due).toBe('2026-04-01');
    workspace = apply(workspace, { type: 'setDue', id: 'd2', at: now, cardId: 'a', due: null });
    expect(workspace.boards[0].cards.a.due).toBeNull();
    workspace = apply(workspace, { type: 'markDone', id: 'm', at: now, cardId: 'a' });
    expect(workspace.boards[0].columns.find((column) => column.id === 'done')!.cardIds).toEqual(['a']);
    expect(workspace.boards[0].cards.a.doneAt).toBe(now);
    expect(planWidgetAction(workspace, { type: 'markDone', id: 'm2', at: now, cardId: 'a' })).toEqual({ actions: [] });
    expect(planWidgetAction(workspace, { type: 'setDue', id: 'd3', at: now, cardId: 'gone', due: null })).toHaveProperty('skip');
  });

  it('starts the timer at the moment of the tap, and stops it there', () => {
    let workspace = apply(workspaceWith([card('a')]), { type: 'startTimer', id: 't1', at: now - 3600_000, cardId: 'a' });
    expect(workspace.timer).toMatchObject({ cardId: 'a', startedAt: now - 3600_000 });
    workspace = apply(workspace, { type: 'stopTimer', id: 't2', at: now });
    expect(workspace.timer).toBeNull();
    expect(workspace.sessions).toHaveLength(1);
    expect(workspace.sessions[0].seconds).toBe(3600);
  });

  it('never lets an old request end or replace a timer started later in the app', () => {
    const running = run(workspaceWith([card('a'), card('b')]), { type: 'startTimer', cardId: 'b', sessionId: 's', at: now });
    expect(planWidgetAction(running, { type: 'startTimer', id: 'x', at: now - 60_000, cardId: 'a' })).toHaveProperty('skip');
    expect(planWidgetAction(running, { type: 'stopTimer', id: 'y', at: now - 60_000 })).toHaveProperty('skip');
  });

  it('ticks habits once per request', () => {
    const tick: WidgetAction = { type: 'checkIn', id: 'c1', at: now, habitId: 'water', day: '2026-03-10', value: 2 };
    const after = apply(workspaceWith([], [], { habits: [habit] }), tick);
    expect(after.checkIns).toHaveLength(1);
    expect(planWidgetAction(after, tick)).toEqual({ actions: [] });
    expect(run(after, { type: 'addCheckIn', checkIn: after.checkIns[0] }).checkIns).toHaveLength(1);
    expect(planWidgetAction(after, { ...tick, id: 'c2', habitId: 'gone' })).toHaveProperty('skip');
  });
});

describe('the widget summary', () => {
  const workspace = workspaceWith([card('a', { due: '2026-03-12' }), card('b')], [card('done', { doneAt: now })], {
    sessions: [session('a', at('2026-03-10', 9), 90)],
    habits: [habit],
    checkIns: [{ id: 'c', habitId: 'water', day: '2026-03-10', value: 3, at: now }],
  });
  const summary = widgetSummary(workspace, computeXp(workspace).events, now);

  it('has today’s time, open cards, deadlines and habits, but no finished cards', () => {
    expect(summary).toMatchObject({ day: '2026-03-10', todaySeconds: 5400, timer: null });
    expect(summary.cards.map((item) => item.id)).toEqual(['a', 'b']);
    expect(summary.deadlines).toEqual([{ cardId: 'a', title: 'a', board: 'Board', due: '2026-03-12' }]);
    expect(summary.habits[0]).toMatchObject({ value: 3, met: true });
  });

  it('shows waiting requests straight away', () => {
    const pending = withPending(summary, [
      { type: 'addCard', id: 'n', at: now, boardId: 'b', title: 'New', due: '2026-03-11' },
      { type: 'markDone', id: 'm', at: now, cardId: 'b' },
      { type: 'startTimer', id: 't', at: now, cardId: 'a' },
      { type: 'setDue', id: 'd', at: now, cardId: 'a', due: null },
    ]);
    expect(pending.cards.map((item) => item.id)).toEqual(['n', 'a']);
    expect(pending.deadlines.map((item) => item.cardId)).toEqual(['n']);
    expect(pending.timer).toMatchObject({ cardId: 'a', startedAt: now });
  });

  it('a tick from yesterday doesn’t change today’s habit', () => {
    const pending = withPending(summary, [{ type: 'checkIn', id: 'c', at: now, habitId: 'water', day: '2026-03-09', value: -3 }]);
    expect(pending.habits[0].value).toBe(3);
  });
});
