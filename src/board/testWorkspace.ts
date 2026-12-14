import { workspaceReducer, type WorkspaceAction } from './reducer';
import { createBoard, defaultProfile, defaultRest, type Card, type Session, type Skill, type Workspace } from './types';

/** Small builders for tests. Not used by the app. */

export function card(id: string, fields: Partial<Card> = {}): Card {
  return { id, title: id, description: '', labelIds: [], due: null, checklist: [], pinned: false, ...fields };
}

export function skill(id: string, fields: Partial<Skill> = {}): Skill {
  return { id, name: id, color: 'blue', tagIds: [], celebratedLevel: 0, ...fields };
}

export function session(cardId: string, startedAt: number, minutes: number, fields: Partial<Session> = {}): Session {
  return {
    id: `s-${cardId}-${startedAt}`,
    boardId: 'b',
    cardId,
    boardTitle: 'Board',
    cardTitle: cardId,
    startedAt,
    endedAt: startedAt + minutes * 60000,
    seconds: minutes * 60,
    ...fields,
  };
}

/** One board "b" with columns todo, doing and done (the finish line). */
export function workspaceWith(todo: Card[], done: Card[] = [], extra: Partial<Workspace> = {}): Workspace {
  const board = createBoard('Board');
  const [first, second, third] = board.columns;
  return {
    labels: [],
    boards: [
      {
        ...board,
        id: 'b',
        columns: [
          { ...first, id: 'todo', cardIds: todo.map((item) => item.id) },
          { ...second, id: 'doing', cardIds: [] },
          { ...third, id: 'done', cardIds: done.map((item) => item.id) },
        ],
        cards: Object.fromEntries([...todo, ...done].map((item) => [item.id, item])),
      },
    ],
    activeBoardId: 'b',
    sessions: [],
    timer: null,
    habits: [],
    checkIns: [],
    rest: defaultRest(),
    profile: defaultProfile(),
    journal: [],
    circleLinks: [],
    skills: [],
    goals: [],
    finishedArchive: [],
    ...extra,
  };
}

export function run(workspace: Workspace, ...actions: WorkspaceAction[]): Workspace {
  return actions.reduce<Workspace>((current, action) => workspaceReducer(current, action)!, workspace);
}

/** Local noon on a day, so tests don't depend on the time zone. */
export function at(day: string, hour = 12): number {
  const [year, month, date] = day.split('-').map(Number);
  return new Date(year, month - 1, date, hour).getTime();
}
