import { activeDaysOf, consistency } from './consistency';
import { toDateKey } from './dates';
import { goalProgress, goalsOfYear, formatGoalValue, formatTarget } from './goals';
import { activeHabits, dayValues, isMet } from './habits';
import { journalDays } from './profile';
import type { BoardAction, WorkspaceAction } from './reducer';
import { secondsByDay } from './stats';
import { doneColumnOf, findCard, isCardDone, type HabitKind, type Workspace } from './types';
import type { WorkEvent } from './xp';

export const WIDGET_TITLE_MAX = 200;
export const WIDGET_NOTE_MAX = 2000;
const MAX_CARDS = 60;
const MAX_DEADLINES = 8;

/** What a widget can see. Small and flat, so any widget (web, Android, Mac) can draw it. */
export type WidgetSummary = {
  v: 1;
  /** The local day the numbers below are for. */
  day: string;
  todaySeconds: number;
  timer: { cardId: string; title: string; startedAt: number } | null;
  streak: { weeks: number; tokens: number; thisWeek: number; needed: number };
  habits: { id: string; name: string; icon?: string; kind: HabitKind; target: number; unit?: string; value: number | null; met: boolean }[];
  deadlines: { cardId: string; title: string; board: string; due: string }[];
  boards: { id: string; title: string }[];
  /** Open cards, for picking one to note, time or finish. */
  cards: { id: string; title: string; boardId: string; due: string | null }[];
  goals: { title: string; value: string; target: string; share: number }[];
};

export function widgetSummary(workspace: Workspace, events: WorkEvent[], now: number): WidgetSummary {
  const today = new Date(now);
  const day = toDateKey(today);
  const weekly = consistency(new Set([...activeDaysOf(events), ...journalDays(workspace.journal)]), workspace.rest, today);
  const current = weekly.weeks[weekly.weeks.length - 1];
  const open = workspace.boards.flatMap((board) =>
    board.columns
      .filter((column) => column !== doneColumnOf(board))
      .flatMap((column) => column.cardIds.map((id) => ({ board, card: board.cards[id] })))
      .filter((item) => item.card),
  );
  const goals = goalsOfYear(workspace.goals, today.getFullYear())
    .filter((goal) => !goal.archived)
    .slice(0, 3)
    .map((goal) => {
      const progress = goalProgress(goal, events, workspace, now);
      return {
        title: goal.title,
        value: formatGoalValue(goal, progress.value),
        target: formatTarget(goal),
        share: goal.target > 0 ? Math.min(1, progress.value / goal.target) : 0,
      };
    });

  return {
    v: 1,
    day,
    todaySeconds: secondsByDay(workspace.sessions).get(day) ?? 0,
    timer: workspace.timer
      ? { cardId: workspace.timer.cardId, title: workspace.timer.cardTitle, startedAt: workspace.timer.startedAt }
      : null,
    streak: {
      weeks: weekly.streak,
      tokens: weekly.tokens,
      thisWeek: current?.monday && current.status !== 'rest' ? current.active : 0,
      needed: current?.needed ?? workspace.rest.weeklyTarget,
    },
    habits: activeHabits(workspace.habits).map((habit) => {
      const value = dayValues(habit, workspace.checkIns).get(day);
      return {
        id: habit.id,
        name: habit.name,
        ...(habit.icon ? { icon: habit.icon } : {}),
        kind: habit.kind,
        target: habit.target,
        ...(habit.unit ? { unit: habit.unit } : {}),
        value: value ?? null,
        met: isMet(habit, value),
      };
    }),
    deadlines: open
      .filter(({ card }) => card.due)
      .sort((a, b) => a.card.due!.localeCompare(b.card.due!))
      .slice(0, MAX_DEADLINES)
      .map(({ board, card }) => ({ cardId: card.id, title: card.title, board: board.title, due: card.due! })),
    boards: workspace.boards.map((board) => ({ id: board.id, title: board.title })),
    cards: open.slice(0, MAX_CARDS).map(({ board, card }) => ({
      id: card.id,
      title: card.title,
      boardId: board.id,
      due: card.due,
    })),
    goals,
  };
}

/** A change a widget asks for. `id` makes applying it twice harmless; `at` is when it was tapped. */
export type WidgetAction =
  | { type: 'addCard'; id: string; at: number; boardId: string; title: string; due: string | null }
  | { type: 'addNote'; id: string; at: number; cardId: string; text: string }
  | { type: 'setDue'; id: string; at: number; cardId: string; due: string | null }
  | { type: 'markDone'; id: string; at: number; cardId: string }
  | { type: 'startTimer'; id: string; at: number; cardId: string }
  | { type: 'stopTimer'; id: string; at: number }
  | { type: 'checkIn'; id: string; at: number; habitId: string; day: string; value: number };

const isText = (value: unknown, max: number): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const isId = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 200;
const isDay = (value: unknown): value is string => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
const isDue = (value: unknown): value is string | null => value === null || isDay(value);

/**
 * Inbox rows come from whoever holds a widget link, so they're checked as strictly as an
 * imported file. Anything odd is dropped.
 */
export function readWidgetAction(value: unknown, now = Date.now()): WidgetAction | null {
  if (typeof value !== 'object' || value === null) return null;
  const action = value as Record<string, unknown>;
  // A tap can't be in the future, nor older than the inbox could plausibly hold.
  if (!isId(action.id) || typeof action.at !== 'number' || action.at > now + 5 * 60_000 || action.at < now - 60 * 86400_000) {
    return null;
  }
  const base = { id: action.id, at: action.at };
  switch (action.type) {
    case 'addCard':
      return isId(action.boardId) && isText(action.title, WIDGET_TITLE_MAX) && isDue(action.due)
        ? { ...base, type: 'addCard', boardId: action.boardId, title: action.title.trim(), due: action.due }
        : null;
    case 'addNote':
      return isId(action.cardId) && isText(action.text, WIDGET_NOTE_MAX)
        ? { ...base, type: 'addNote', cardId: action.cardId, text: action.text.trim() }
        : null;
    case 'setDue':
      return isId(action.cardId) && isDue(action.due) ? { ...base, type: 'setDue', cardId: action.cardId, due: action.due } : null;
    case 'markDone':
    case 'startTimer':
      return isId(action.cardId) ? { ...base, type: action.type, cardId: action.cardId } : null;
    case 'stopTimer':
      return { ...base, type: 'stopTimer' };
    case 'checkIn':
      return isId(action.habitId) &&
        isDay(action.day) &&
        typeof action.value === 'number' &&
        Number.isFinite(action.value) &&
        Math.abs(action.value) <= 1e6
        ? { ...base, type: 'checkIn', habitId: action.habitId, day: action.day, value: action.value }
        : null;
    default:
      return null;
  }
}

export type WidgetPlan = { actions: WorkspaceAction[] } | { skip: string };

const board = (boardId: string, action: BoardAction): WorkspaceAction => ({ type: 'board', boardId, action });

/** Turns a widget's request into ordinary app actions, or says why it can't be applied. */
export function planWidgetAction(workspace: Workspace, action: WidgetAction): WidgetPlan {
  switch (action.type) {
    case 'addCard': {
      const target = workspace.boards.find((item) => item.id === action.boardId) ?? workspace.boards[0];
      const column = target?.columns[0];
      if (!target || !column || target.columns.length < 2) return { skip: 'a board to add it to' };
      // The request's id becomes the card's id, so a second copy of the request does nothing.
      if (findCard(workspace, action.id)) return { actions: [] };
      return {
        actions: [
          board(target.id, {
            type: 'addCard',
            columnId: column.id,
            at: action.at,
            card: { id: action.id, title: action.title, description: '', labelIds: [], due: action.due, checklist: [], pinned: false },
          }),
        ],
      };
    }
    case 'addNote': {
      const found = findCard(workspace, action.cardId);
      if (!found) return { skip: 'the card for a note' };
      const stamp = toDateKey(new Date(action.at));
      const line = `${stamp}: ${action.text}`;
      if (found.card.description.includes(line)) return { actions: [] };
      const description = found.card.description.trim() ? `${found.card.description.trimEnd()}\n\n${line}` : line;
      return { actions: [board(found.board.id, { type: 'updateCard', id: found.card.id, patch: { description } })] };
    }
    case 'setDue': {
      const found = findCard(workspace, action.cardId);
      if (!found) return { skip: 'the card for a deadline' };
      if (found.card.due === action.due) return { actions: [] };
      return { actions: [board(found.board.id, { type: 'updateCard', id: found.card.id, patch: { due: action.due } })] };
    }
    case 'markDone': {
      const found = findCard(workspace, action.cardId);
      if (!found) return { skip: 'the card to finish' };
      const done = doneColumnOf(found.board);
      if (!done) return { skip: 'a Done column' };
      if (isCardDone(found.board, found.card.id)) return { actions: [] };
      return {
        actions: [
          board(found.board.id, { type: 'moveCard', cardId: found.card.id, toColumnId: done.id, index: 0, at: action.at }),
        ],
      };
    }
    case 'startTimer': {
      if (!findCard(workspace, action.cardId)) return { skip: 'the card to time' };
      const timer = workspace.timer;
      if (timer?.cardId === action.cardId && timer.startedAt <= action.at) return { actions: [] };
      // A timer started in the app after the tap is newer; the old request mustn't end it.
      if (timer && timer.startedAt > action.at) return { skip: 'the timer (a newer one is running)' };
      return { actions: [{ type: 'startTimer', cardId: action.cardId, sessionId: `w-${action.id}`, at: action.at }] };
    }
    case 'stopTimer': {
      const timer = workspace.timer;
      if (!timer) return { actions: [] };
      if (timer.startedAt > action.at) return { skip: 'the timer (it was started after the tap)' };
      return { actions: [{ type: 'stopTimer', sessionId: `w-${action.id}`, at: action.at }] };
    }
    case 'checkIn': {
      if (!workspace.habits.some((habit) => habit.id === action.habitId)) return { skip: 'the habit' };
      if (workspace.checkIns.some((checkIn) => checkIn.id === action.id)) return { actions: [] };
      return {
        actions: [
          { type: 'addCheckIn', checkIn: { id: action.id, habitId: action.habitId, day: action.day, value: action.value, at: action.at } },
        ],
      };
    }
  }
}

/**
 * The summary as it will look once waiting requests are applied, so a widget shows a tap
 * straight away instead of waiting for the app to open.
 */
export function withPending(summary: WidgetSummary, pending: WidgetAction[]): WidgetSummary {
  let next = summary;
  for (const action of pending) {
    switch (action.type) {
      case 'addCard':
        if (next.cards.some((card) => card.id === action.id)) break;
        next = {
          ...next,
          cards: [{ id: action.id, title: action.title, boardId: action.boardId, due: action.due }, ...next.cards],
          deadlines: action.due
            ? [...next.deadlines, { cardId: action.id, title: action.title, board: next.boards.find((b) => b.id === action.boardId)?.title ?? '', due: action.due }].sort((a, b) => a.due.localeCompare(b.due))
            : next.deadlines,
        };
        break;
      case 'setDue': {
        const card = next.cards.find((item) => item.id === action.cardId);
        const others = next.deadlines.filter((item) => item.cardId !== action.cardId);
        next = {
          ...next,
          cards: next.cards.map((item) => (item.id === action.cardId ? { ...item, due: action.due } : item)),
          deadlines:
            action.due && card
              ? [...others, { cardId: card.id, title: card.title, board: next.boards.find((b) => b.id === card.boardId)?.title ?? '', due: action.due }].sort((a, b) => a.due.localeCompare(b.due))
              : others,
        };
        break;
      }
      case 'markDone':
        next = {
          ...next,
          cards: next.cards.filter((item) => item.id !== action.cardId),
          deadlines: next.deadlines.filter((item) => item.cardId !== action.cardId),
          timer: next.timer?.cardId === action.cardId ? null : next.timer,
        };
        break;
      case 'startTimer': {
        if (next.timer && next.timer.startedAt > action.at) break;
        const card = next.cards.find((item) => item.id === action.cardId);
        if (card) next = { ...next, timer: { cardId: card.id, title: card.title, startedAt: action.at } };
        break;
      }
      case 'stopTimer':
        if (next.timer && next.timer.startedAt <= action.at) next = { ...next, timer: null };
        break;
      case 'checkIn':
        if (action.day !== next.day) break;
        next = {
          ...next,
          habits: next.habits.map((habit) => {
            if (habit.id !== action.habitId) return habit;
            const value =
              habit.kind === 'number' ? action.value : Math.max(0, (habit.value ?? 0) + action.value);
            const met = habit.kind === 'count' ? value >= Math.max(1, habit.target) : habit.kind === 'check' ? value >= 1 : true;
            return { ...habit, value, met };
          }),
        };
        break;
      case 'addNote':
        break;
    }
  }
  return next;
}
