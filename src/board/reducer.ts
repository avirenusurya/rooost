import {
  doneColumnOf,
  findCard,
  isCardDone,
  withDoneColumn,
  withoutDoneAt,
  type Board,
  type BoardColor,
  type Card,
  type FinishedRecord,
  type CheckIn,
  type Goal,
  type Habit,
  type JournalEntry,
  type Profile,
  type RestSettings,
  type GoalEntry,
  type Label,
  type Session,
  type Skill,
  type Workspace,
} from './types';

export const MIN_SESSION_SECONDS = 10;

const NO_DUE_DATE = '9999-12-31';

export type BoardAction =
  | { type: 'replace'; board: Board }
  | { type: 'renameBoard'; title: string }
  | { type: 'setColor'; color: BoardColor }
  | { type: 'addColumn'; id: string; title: string }
  | { type: 'renameColumn'; id: string; title: string }
  | { type: 'deleteColumn'; id: string }
  | { type: 'moveColumn'; activeId: string; overId: string }
  | { type: 'addCard'; columnId: string; card: Card; at: number }
  | { type: 'updateCard'; id: string; patch: Partial<Omit<Card, 'id'>> }
  | { type: 'deleteCard'; id: string }
  | { type: 'moveCard'; cardId: string; toColumnId: string; index: number; at: number }
  | { type: 'duplicateCard'; sourceId: string; card: Card; at: number }
  | { type: 'sortColumnByDue'; id: string }
  | { type: 'clearDone' }
  | { type: 'setDefaultSkills'; skillIds: string[] };

export type WorkspaceAction =
  | { type: 'replaceAll'; workspace: Workspace }
  | { type: 'board'; boardId: string; action: BoardAction }
  | { type: 'switchBoard'; id: string }
  | { type: 'addBoard'; board: Board }
  | { type: 'deleteBoard'; id: string; fallback: Board }
  | { type: 'moveBoard'; activeId: string; overId: string }
  | { type: 'moveCardToBoard'; cardId: string; toBoardId: string; at: number }
  | { type: 'moveLabel'; activeId: string; overId: string }
  | { type: 'addLabel'; label: Label }
  | { type: 'updateLabel'; id: string; patch: Partial<Omit<Label, 'id'>> }
  | { type: 'deleteLabel'; id: string }
  | { type: 'startTimer'; cardId: string; sessionId: string; at: number }
  | { type: 'stopTimer'; sessionId: string; at: number; seconds?: number }
  | { type: 'discardTimer' }
  | { type: 'deleteSession'; id: string }
  | { type: 'keepTimer'; at: number }
  | { type: 'addSkill'; skill: Skill }
  | { type: 'updateSkill'; id: string; patch: Partial<Omit<Skill, 'id'>> }
  | { type: 'deleteSkill'; id: string }
  | { type: 'moveSkill'; activeId: string; overId: string }
  | { type: 'markCelebrated'; levels: Record<string, number> }
  | { type: 'addGoal'; goal: Goal }
  | { type: 'updateGoal'; id: string; patch: Partial<Omit<Goal, 'id'>> }
  | { type: 'deleteGoal'; id: string }
  | { type: 'moveGoal'; activeId: string; overId: string }
  | { type: 'addGoalEntry'; goalId: string; entry: GoalEntry }
  | { type: 'deleteGoalEntry'; goalId: string; entryId: string }
  | { type: 'markGoalsCelebrated'; ids: string[] }
  | { type: 'carryOverGoals'; goals: Goal[]; relink: [string, string][] }
  | { type: 'addSession'; session: Session }
  | { type: 'updateSession'; id: string; patch: Pick<Session, 'startedAt' | 'endedAt' | 'seconds'> }
  | { type: 'addHabit'; habit: Habit }
  | { type: 'updateHabit'; id: string; patch: Partial<Omit<Habit, 'id'>> }
  | { type: 'deleteHabit'; id: string }
  | { type: 'moveHabit'; activeId: string; overId: string }
  | { type: 'addCheckIn'; checkIn: CheckIn }
  | { type: 'removeCheckIns'; ids: string[] }
  | { type: 'setRest'; rest: RestSettings }
  | { type: 'setProfile'; patch: Partial<Profile> }
  | { type: 'saveJournal'; entry: JournalEntry }
  | { type: 'deleteJournal'; id: string }
  | { type: 'setCircleLink'; goalId: string; skillIds: string[] }
  | { type: 'applyYearPlan'; skills: Skill[]; goals: Goal[]; habits: Habit[]; profile: Partial<Profile> };

function moved<T extends { id: string }>(list: T[], activeId: string, overId: string): T[] {
  const from = list.findIndex((item) => item.id === activeId);
  const to = list.findIndex((item) => item.id === overId);
  if (from < 0 || to < 0 || from === to) return list;
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

function moveCard(board: Board, cardId: string, toColumnId: string, index: number): Board {
  const from = board.columns.find((column) => column.cardIds.includes(cardId));
  const to = board.columns.find((column) => column.id === toColumnId);
  if (!from || !to) return board;

  const remaining = from.cardIds.filter((id) => id !== cardId);
  const target = from.id === to.id ? remaining : to.cardIds;
  const clamped = Math.max(0, Math.min(index, target.length));

  if (from.id === to.id && from.cardIds.indexOf(cardId) === clamped) return board;

  const inserted = [...target.slice(0, clamped), cardId, ...target.slice(clamped)];
  return {
    ...board,
    columns: board.columns.map((column) => {
      if (column.id === to.id) return { ...column, cardIds: inserted };
      if (column.id === from.id) return { ...column, cardIds: remaining };
      return column;
    }),
  };
}

/** Cards that reach Done remember when, so it can show today's. Cards that leave it forget. */
function markFinished(before: Board, after: Board, at: number): Board {
  const wasDone = new Set(doneColumnOf(before)?.cardIds);
  const isDone = new Set(doneColumnOf(after)?.cardIds);
  let cards = after.cards;
  const set = (card: Card) => {
    if (cards === after.cards) cards = { ...after.cards };
    cards[card.id] = card;
  };
  for (const id of isDone) {
    if (!wasDone.has(id) && cards[id]) set({ ...cards[id], doneAt: at });
  }
  for (const id of wasDone) {
    if (!isDone.has(id) && cards[id]?.doneAt !== undefined) set(withoutDoneAt(cards[id]));
  }
  return cards === after.cards ? after : { ...after, cards };
}

export function boardReducer(board: Board, action: BoardAction): Board {
  // Putting back a saved copy (a cancelled drag) keeps its finish times as they were.
  if (action.type === 'replace') return action.board;
  const next = withDoneColumn(changeBoard(board, action));
  return 'at' in action ? markFinished(board, next, action.at) : next;
}

function changeBoard(board: Board, action: Exclude<BoardAction, { type: 'replace' }>): Board {
  switch (action.type) {
    case 'renameBoard':
      return { ...board, title: action.title };

    case 'setColor':
      return { ...board, color: action.color };

    case 'addColumn': {
      // New columns go in front of the finish line.
      const added = { id: action.id, title: action.title, cardIds: [] };
      const done = doneColumnOf(board);
      const at = done ? board.columns.indexOf(done) : board.columns.length;
      return { ...board, columns: [...board.columns.slice(0, at), added, ...board.columns.slice(at)] };
    }

    case 'renameColumn':
      return {
        ...board,
        columns: board.columns.map((column) =>
          column.id === action.id ? { ...column, title: action.title } : column,
        ),
      };

    case 'deleteColumn': {
      const column = board.columns.find((item) => item.id === action.id);
      // The Done column stays, so finished work always has somewhere to go.
      if (!column || column === doneColumnOf(board)) return board;
      const cards = { ...board.cards };
      column.cardIds.forEach((id) => delete cards[id]);
      return { ...board, cards, columns: board.columns.filter((item) => item.id !== action.id) };
    }

    case 'moveColumn': {
      const columns = moved(board.columns, action.activeId, action.overId);
      return columns === board.columns ? board : { ...board, columns };
    }

    case 'addCard': {
      // A board's default skills are copied in once; the card owns them from then on.
      const card =
        action.card.skillIds?.length || !board.defaultSkillIds?.length
          ? action.card
          : { ...action.card, skillIds: [...board.defaultSkillIds] };
      return {
        ...board,
        cards: { ...board.cards, [card.id]: card },
        columns: board.columns.map((column) =>
          column.id === action.columnId ? { ...column, cardIds: [...column.cardIds, card.id] } : column,
        ),
      };
    }

    case 'updateCard': {
      const card = board.cards[action.id];
      if (!card) return board;
      return { ...board, cards: { ...board.cards, [action.id]: { ...card, ...action.patch } } };
    }

    case 'deleteCard': {
      const cards = { ...board.cards };
      delete cards[action.id];
      return {
        ...board,
        cards,
        columns: board.columns.map((column) => ({
          ...column,
          cardIds: column.cardIds.filter((id) => id !== action.id),
        })),
      };
    }

    case 'moveCard':
      return moveCard(board, action.cardId, action.toColumnId, action.index);

    case 'duplicateCard': {
      const from = board.columns.find((column) => column.cardIds.includes(action.sourceId));
      if (!from) return board;
      // A finished card is copied to be done again, so the copy goes back to the start.
      const finished = from === doneColumnOf(board);
      const to = finished ? (board.columns.find((column) => column !== from) ?? from) : from;
      const at = finished ? to.cardIds.length : from.cardIds.indexOf(action.sourceId) + 1;
      return {
        ...board,
        cards: { ...board.cards, [action.card.id]: action.card },
        columns: board.columns.map((column) =>
          column === to
            ? { ...column, cardIds: [...column.cardIds.slice(0, at), action.card.id, ...column.cardIds.slice(at)] }
            : column,
        ),
      };
    }

    case 'sortColumnByDue': {
      const dueOf = (id: string) => board.cards[id]?.due ?? NO_DUE_DATE;
      return {
        ...board,
        columns: board.columns.map((column) =>
          column.id === action.id
            ? { ...column, cardIds: [...column.cardIds].sort((a, b) => dueOf(a).localeCompare(dueOf(b))) }
            : column,
        ),
      };
    }

    case 'clearDone': {
      const done = doneColumnOf(board);
      if (!done) return board;
      const cards = { ...board.cards };
      done.cardIds.forEach((id) => delete cards[id]);
      return {
        ...board,
        cards,
        columns: board.columns.map((column) => (column === done ? { ...column, cardIds: [] } : column)),
      };
    }

    case 'setDefaultSkills':
      return { ...board, defaultSkillIds: action.skillIds };
  }
}

/**
 * Finished cards that disappear (deleted, cleared from Done, or on a deleted board)
 * are written to the archive, so their XP and goal progress survive. A card that
 * only moved to another board keeps its id, so it isn't archived.
 */
function archiveFinished(before: Workspace, after: Workspace): Workspace {
  if (before.boards === after.boards) return after;
  const remaining = new Set<string>();
  for (const board of after.boards) for (const id of Object.keys(board.cards)) remaining.add(id);

  const records: FinishedRecord[] = [];
  for (const board of before.boards) {
    for (const id of doneColumnOf(board)?.cardIds ?? []) {
      const card = board.cards[id];
      if (!card || remaining.has(id)) continue;
      records.push({
        cardId: card.id,
        boardId: board.id,
        cardTitle: card.title,
        boardTitle: board.title,
        ...(card.doneAt === undefined ? {} : { doneAt: card.doneAt }),
        skillIds: card.skillIds ?? [],
        labelIds: card.labelIds,
        goalIds: card.goalIds ?? [],
        checkedItems: card.checklist.filter((item) => item.done).length,
      });
    }
  }
  if (records.length === 0) return after;
  const known = new Set(after.finishedArchive.map((record) => record.cardId));
  const fresh = records.filter((record) => !known.has(record.cardId));
  return fresh.length === 0 ? after : { ...after, finishedArchive: [...after.finishedArchive, ...fresh] };
}

function withoutId(ids: string[] | undefined, id: string): string[] | undefined {
  return ids?.includes(id) ? ids.filter((item) => item !== id) : ids;
}

/** Changes every card on every board, keeping boards and cards that didn't change. */
function mapCards(workspace: Workspace, change: (card: Card) => Card): Workspace {
  let changedAny = false;
  const boards = workspace.boards.map((board) => {
    let cards: Record<string, Card> | null = null;
    for (const [id, card] of Object.entries(board.cards)) {
      const next = change(card);
      if (next !== card) {
        cards ??= { ...board.cards };
        cards[id] = next;
      }
    }
    if (!cards) return board;
    changedAny = true;
    return { ...board, cards };
  });
  return changedAny ? { ...workspace, boards } : workspace;
}

/** Keeps the card's id, so its hours and any running timer come along with it. */
function moveCardToBoard(workspace: Workspace, cardId: string, toBoardId: string, at: number): Workspace {
  const found = findCard(workspace, cardId);
  const target = workspace.boards.find((board) => board.id === toBoardId);
  if (!found || !target || target.id === found.board.id || target.columns.length === 0) return workspace;

  const source = found.board;
  const from = source.columns.find((column) => column.cardIds.includes(cardId));
  if (!from) return workspace;
  const wasDone = isCardDone(source, cardId);
  const destination =
    (wasDone ? doneColumnOf(target) : null) ??
    target.columns.find((column) => column.title === from.title) ??
    target.columns[0];
  // A finished card keeps the day it was finished; one that lands in Done here is finished now.
  const card =
    destination !== doneColumnOf(target)
      ? withoutDoneAt(found.card)
      : wasDone
        ? found.card
        : { ...found.card, doneAt: at };

  const sourceCards = { ...source.cards };
  delete sourceCards[cardId];
  const nowHere = { boardId: target.id, boardTitle: target.title };

  return {
    ...workspace,
    boards: workspace.boards.map((board) => {
      if (board.id === source.id) {
        return {
          ...board,
          cards: sourceCards,
          columns: board.columns.map((column) =>
            column === from
              ? { ...column, cardIds: column.cardIds.filter((id) => id !== cardId) }
              : column,
          ),
        };
      }
      if (board.id === target.id) {
        return {
          ...board,
          cards: { ...board.cards, [cardId]: card },
          columns: board.columns.map((column) =>
            column === destination ? { ...column, cardIds: [...column.cardIds, cardId] } : column,
          ),
        };
      }
      return board;
    }),
    sessions: workspace.sessions.map((session) =>
      session.cardId === cardId ? { ...session, ...nowHere } : session,
    ),
    timer: workspace.timer?.cardId === cardId ? { ...workspace.timer, ...nowHere } : workspace.timer,
  };
}

function finishTimer(
  workspace: Workspace,
  sessionId: string,
  at: number,
  seconds?: number,
): Workspace {
  const timer = workspace.timer;
  if (!timer) return workspace;

  const elapsed = Math.max(0, Math.round((at - timer.startedAt) / 1000));
  const kept = Math.min(seconds ?? elapsed, elapsed);
  if (kept < MIN_SESSION_SECONDS) return { ...workspace, timer: null };

  const found = findCard(workspace, timer.cardId);
  const session: Session = {
    id: sessionId,
    boardId: timer.boardId,
    cardId: timer.cardId,
    boardTitle: found?.board.title ?? timer.boardTitle,
    cardTitle: found?.card.title ?? timer.cardTitle,
    startedAt: timer.startedAt,
    endedAt: timer.startedAt + kept * 1000,
    seconds: kept,
    labelIds: found?.card.labelIds ?? [],
    skillIds: found?.card.skillIds ?? [],
    goalIds: found?.card.goalIds ?? [],
  };
  return { ...workspace, timer: null, sessions: [...workspace.sessions, session] };
}

export function workspaceReducer(
  workspace: Workspace | null,
  action: WorkspaceAction,
): Workspace | null {
  if (action.type === 'replaceAll') return action.workspace;
  if (!workspace) return workspace;
  return archiveFinished(workspace, changeWorkspace(workspace, action));
}

function changeWorkspace(
  workspace: Workspace,
  action: Exclude<WorkspaceAction, { type: 'replaceAll' }>,
): Workspace {
  switch (action.type) {
    case 'board':
      return {
        ...workspace,
        boards: workspace.boards.map((board) =>
          board.id === action.boardId ? boardReducer(board, action.action) : board,
        ),
      };

    case 'switchBoard':
      return { ...workspace, activeBoardId: action.id };

    case 'addBoard':
      return { ...workspace, boards: [...workspace.boards, action.board], activeBoardId: action.board.id };

    case 'deleteBoard': {
      const index = workspace.boards.findIndex((board) => board.id === action.id);
      if (index < 0) return workspace;
      const remaining = workspace.boards.filter((board) => board.id !== action.id);
      const boards = remaining.length > 0 ? remaining : [action.fallback];
      const activeBoardId =
        workspace.activeBoardId === action.id
          ? boards[Math.min(index, boards.length - 1)].id
          : workspace.activeBoardId;
      return { ...workspace, boards, activeBoardId };
    }

    case 'moveBoard': {
      const boards = moved(workspace.boards, action.activeId, action.overId);
      return boards === workspace.boards ? workspace : { ...workspace, boards };
    }

    case 'moveCardToBoard':
      return moveCardToBoard(workspace, action.cardId, action.toBoardId, action.at);

    case 'moveLabel': {
      const labels = moved(workspace.labels, action.activeId, action.overId);
      return labels === workspace.labels ? workspace : { ...workspace, labels };
    }

    case 'addLabel':
      return { ...workspace, labels: [...workspace.labels, action.label] };

    case 'updateLabel':
      return {
        ...workspace,
        labels: workspace.labels.map((label) =>
          label.id === action.id ? { ...label, ...action.patch } : label,
        ),
      };

    case 'deleteLabel':
      return {
        ...workspace,
        labels: workspace.labels.filter((label) => label.id !== action.id),
        boards: workspace.boards.map((board) => ({
          ...board,
          cards: Object.fromEntries(
            Object.entries(board.cards).map(([id, card]) => [
              id,
              card.labelIds.includes(action.id)
                ? { ...card, labelIds: card.labelIds.filter((labelId) => labelId !== action.id) }
                : card,
            ]),
          ),
        })),
      };

    case 'startTimer': {
      const found = findCard(workspace, action.cardId);
      if (!found || workspace.timer?.cardId === action.cardId) return workspace;
      return {
        ...finishTimer(workspace, action.sessionId, action.at),
        timer: {
          boardId: found.board.id,
          cardId: found.card.id,
          boardTitle: found.board.title,
          cardTitle: found.card.title,
          startedAt: action.at,
          checkedAt: action.at,
        },
      };
    }

    case 'stopTimer':
      return finishTimer(workspace, action.sessionId, action.at, action.seconds);

    case 'discardTimer':
      return { ...workspace, timer: null };

    case 'deleteSession':
      return {
        ...workspace,
        sessions: workspace.sessions.filter((session) => session.id !== action.id),
      };

    case 'keepTimer':
      return workspace.timer
        ? { ...workspace, timer: { ...workspace.timer, checkedAt: action.at } }
        : workspace;

    case 'addSkill':
      return { ...workspace, skills: [...workspace.skills, action.skill] };

    case 'updateSkill': {
      const skills = workspace.skills.map((skill) =>
        skill.id === action.id ? { ...skill, ...action.patch } : skill,
      );
      // An archived skill stops being handed to new cards.
      if (!action.patch.archived) return { ...workspace, skills };
      return {
        ...workspace,
        skills,
        boards: workspace.boards.map((board) =>
          board.defaultSkillIds?.includes(action.id)
            ? { ...board, defaultSkillIds: withoutId(board.defaultSkillIds, action.id) }
            : board,
        ),
      };
    }

    case 'deleteSkill': {
      // Snapshots on sessions and the archive keep the id; it's simply no longer known.
      const unlinked = mapCards(workspace, (card) =>
        card.skillIds?.includes(action.id) ? { ...card, skillIds: withoutId(card.skillIds, action.id) } : card,
      );
      return {
        ...unlinked,
        skills: workspace.skills.filter((skill) => skill.id !== action.id),
        boards: unlinked.boards.map((board) =>
          board.defaultSkillIds?.includes(action.id)
            ? { ...board, defaultSkillIds: withoutId(board.defaultSkillIds, action.id) }
            : board,
        ),
        goals: workspace.goals.map((goal) =>
          goal.sources.skillIds.includes(action.id)
            ? { ...goal, sources: { ...goal.sources, skillIds: withoutId(goal.sources.skillIds, action.id)! } }
            : goal,
        ),
      };
    }

    case 'moveSkill': {
      const skills = moved(workspace.skills, action.activeId, action.overId);
      return skills === workspace.skills ? workspace : { ...workspace, skills };
    }

    case 'markCelebrated': {
      let changed = false;
      const skills = workspace.skills.map((skill) => {
        const level = action.levels[skill.id];
        if (level === undefined || level <= skill.celebratedLevel) return skill;
        changed = true;
        return { ...skill, celebratedLevel: level };
      });
      return changed ? { ...workspace, skills } : workspace;
    }

    case 'addGoal':
      return { ...workspace, goals: [...workspace.goals, action.goal] };

    case 'updateGoal':
      return {
        ...workspace,
        goals: workspace.goals.map((goal) => (goal.id === action.id ? { ...goal, ...action.patch } : goal)),
      };

    case 'deleteGoal': {
      const unlinked = mapCards(workspace, (card) =>
        card.goalIds?.includes(action.id) ? { ...card, goalIds: withoutId(card.goalIds, action.id) } : card,
      );
      return { ...unlinked, goals: workspace.goals.filter((goal) => goal.id !== action.id) };
    }

    case 'moveGoal': {
      const goals = moved(workspace.goals, action.activeId, action.overId);
      return goals === workspace.goals ? workspace : { ...workspace, goals };
    }

    case 'addGoalEntry':
      return {
        ...workspace,
        goals: workspace.goals.map((goal) =>
          goal.id === action.goalId ? { ...goal, entries: [...goal.entries, action.entry] } : goal,
        ),
      };

    case 'deleteGoalEntry':
      return {
        ...workspace,
        goals: workspace.goals.map((goal) =>
          goal.id === action.goalId
            ? { ...goal, entries: goal.entries.filter((entry) => entry.id !== action.entryId) }
            : goal,
        ),
      };

    case 'addSession':
      if (workspace.sessions.some((session) => session.id === action.session.id)) return workspace;
      return { ...workspace, sessions: [...workspace.sessions, action.session] };

    case 'updateSession':
      return {
        ...workspace,
        sessions: workspace.sessions.map((session) =>
          session.id === action.id ? { ...session, ...action.patch, manual: true } : session,
        ),
      };

    case 'addHabit':
      return { ...workspace, habits: [...workspace.habits, action.habit] };

    case 'updateHabit':
      return {
        ...workspace,
        habits: workspace.habits.map((habit) => (habit.id === action.id ? { ...habit, ...action.patch } : habit)),
      };

    case 'deleteHabit':
      // Its check-ins go too, so its XP and active days disappear with it. Undo brings both back.
      return {
        ...workspace,
        habits: workspace.habits.filter((habit) => habit.id !== action.id),
        checkIns: workspace.checkIns.filter((checkIn) => checkIn.habitId !== action.id),
      };

    case 'moveHabit': {
      const habits = moved(workspace.habits, action.activeId, action.overId);
      return habits === workspace.habits ? workspace : { ...workspace, habits };
    }

    case 'addCheckIn':
      if (!workspace.habits.some((habit) => habit.id === action.checkIn.habitId)) return workspace;
      if (workspace.checkIns.some((checkIn) => checkIn.id === action.checkIn.id)) return workspace;
      return { ...workspace, checkIns: [...workspace.checkIns, action.checkIn] };

    case 'removeCheckIns': {
      const ids = new Set(action.ids);
      return { ...workspace, checkIns: workspace.checkIns.filter((checkIn) => !ids.has(checkIn.id)) };
    }

    case 'setRest':
      return { ...workspace, rest: action.rest };

    case 'setProfile':
      return { ...workspace, profile: { ...workspace.profile, ...action.patch } };

    case 'saveJournal': {
      const exists = workspace.journal.some((entry) => entry.id === action.entry.id);
      return {
        ...workspace,
        journal: exists
          ? workspace.journal.map((entry) => (entry.id === action.entry.id ? action.entry : entry))
          : [...workspace.journal, action.entry],
      };
    }

    case 'deleteJournal':
      return { ...workspace, journal: workspace.journal.filter((entry) => entry.id !== action.id) };

    case 'setCircleLink': {
      const others = workspace.circleLinks.filter((link) => link.goalId !== action.goalId);
      const skillIds = [...new Set(action.skillIds)];
      return { ...workspace, circleLinks: skillIds.length ? [...others, { goalId: action.goalId, skillIds }] : others };
    }

    case 'applyYearPlan': {
      // Planned by planYear, which already skips anything you have; ids are checked again in case.
      const skillIds = new Set(workspace.skills.map((skill) => skill.id));
      const goalIds = new Set(workspace.goals.map((goal) => goal.id));
      const habitIds = new Set(workspace.habits.map((habit) => habit.id));
      return {
        ...workspace,
        skills: [...workspace.skills, ...action.skills.filter((skill) => !skillIds.has(skill.id))],
        goals: [...workspace.goals, ...action.goals.filter((goal) => !goalIds.has(goal.id))],
        habits: [...workspace.habits, ...action.habits.filter((habit) => !habitIds.has(habit.id))],
        profile: { ...workspace.profile, ...action.profile },
      };
    }

    case 'markGoalsCelebrated': {
      const ids = new Set(action.ids);
      if (!workspace.goals.some((goal) => ids.has(goal.id) && !goal.celebrated)) return workspace;
      return {
        ...workspace,
        goals: workspace.goals.map((goal) => (ids.has(goal.id) ? { ...goal, celebrated: true } : goal)),
      };
    }

    case 'carryOverGoals': {
      // Unfinished cards move to the new year's copy. Finished ones keep the old link,
      // so last year's review stays right.
      const relink = new Map(action.relink);
      const finished = new Set(
        workspace.boards.flatMap((board) => doneColumnOf(board)?.cardIds ?? []),
      );
      const relinked = mapCards(workspace, (card) => {
        if (finished.has(card.id) || !card.goalIds?.some((id) => relink.has(id))) return card;
        return { ...card, goalIds: card.goalIds.map((id) => relink.get(id) ?? id) };
      });
      return { ...relinked, goals: [...workspace.goals, ...action.goals] };
    }
  }
}
