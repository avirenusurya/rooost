import { toDateKey } from './dates';
import { DEFAULT_LABELS } from './labels';

export type LabelColor = 'yellow' | 'orange' | 'red' | 'pink' | 'purple' | 'blue' | 'teal' | 'green';

export type BoardColor = 'green' | 'purple' | 'blue' | 'orange' | 'pink' | 'teal';

export const BOARD_COLORS: BoardColor[] = ['green', 'purple', 'blue', 'orange', 'pink', 'teal'];

export type Label = { id: string; name: string; color: LabelColor };

export type ChecklistItem = { id: string; text: string; done: boolean };

export type Card = {
  id: string;
  title: string;
  description: string;
  labelIds: string[];
  /** Local calendar date, YYYY-MM-DD. */
  due: string | null;
  checklist: ChecklistItem[];
  pinned: boolean;
  /** When the card last reached the Done column. Missing on cards finished before this was kept. */
  doneAt?: number;
  /** Skills picked for this card, at most MAX_CARD_SKILLS. Missing on cards from before skills. */
  skillIds?: string[];
  /** Goals this card counts toward, at most MAX_CARD_GOALS. */
  goalIds?: string[];
};

export type Column = {
  id: string;
  title: string;
  cardIds: string[];
  /** Marks the finish line, so it stays the Done column wherever it sits or whatever it's called. */
  done?: boolean;
};

export type Board = {
  id: string;
  title: string;
  color: BoardColor;
  columns: Column[];
  cards: Record<string, Card>;
  /** Copied onto cards made on this board. Changing it later leaves existing cards alone. */
  defaultSkillIds?: string[];
};

/** Titles are copied in so history survives the card or board being deleted. */
export type Session = {
  id: string;
  boardId: string;
  cardId: string;
  boardTitle: string;
  cardTitle: string;
  startedAt: number;
  endedAt: number;
  seconds: number;
  /** Used for tag totals once the card itself has been deleted. */
  labelIds?: string[];
  /** The card's own skills and goals when the session ended, for once the card is deleted. */
  skillIds?: string[];
  goalIds?: string[];
  /** Added or edited by hand rather than timed. */
  manual?: boolean;
  /** Logged straight to skills or tags, with no card. Its cardId is a made-up id that matches no card. */
  free?: boolean;
};

export type HabitKind = 'check' | 'count' | 'number';

/** Something recurring that isn't a task: meditate, water ×8, sleep hours. */
export type Habit = {
  id: string;
  name: string;
  icon?: string;
  kind: HabitKind;
  /** Count habits: how many make the day. Ignored for the other kinds. */
  target: number;
  unit?: string;
  /** Days a week you aim for, 1 to 7. */
  perWeek: number;
  skillId?: string;
  archived?: boolean;
  createdAt: number;
};

/** One tap or entry for a habit on a day. A day's value is the sum (count, check) or the latest (number). */
export type CheckIn = { id: string; habitId: string; day: string; value: number; at: number };

/** Who you are, for the Profile page. Private: it syncs with your workspace and nowhere else. */
export type Profile = {
  name: string;
  emoji: string;
  bio: string;
  /** A word to steer the year by. */
  word: string;
  /** Who you want to be by December. */
  intention: string;
};

export type JournalEntry = {
  id: string;
  day: string;
  /** A daily entry, or a monthly check-in for one life area (a skill). */
  kind: 'day' | 'area';
  areaId?: string;
  text: string;
  prompts: { win?: string; lesson?: string; grateful?: string };
  /** Area check-ins: how it went, 1 to 5. */
  rating?: number;
  updatedAt: number;
};

/** Days that never count against you. */
export type RestSettings = {
  /** Weekdays off, 0 = Sunday … 6 = Saturday. */
  weekdays: number[];
  /** Single days off, YYYY-MM-DD. */
  days: string[];
  /** Active days a week that make it a good week, 1 to 7. */
  weeklyTarget: number;
};

/** An area of life to grow in. XP is worked out from your work, never stored. */
export type Skill = {
  id: string;
  name: string;
  color: LabelColor;
  icon?: string;
  /** Cards with any of these tags count toward the skill too. Kept after a tag is deleted, so history survives. */
  tagIds: string[];
  archived?: boolean;
  /** The highest level already celebrated, so a level is never celebrated twice. */
  celebratedLevel: number;
};

export type GoalMetric = 'tasks' | 'hours' | 'xp' | 'manual';

export type GoalEntry = { id: string; day: string; amount: number; note?: string };

/** Something to reach by the end of a calendar year. Linked cards always count toward it. */
export type Goal = {
  id: string;
  year: number;
  title: string;
  /** YYYY-MM-DD. Only work from this day to Dec 31 counts, and pace is measured over the same days. */
  startDay: string;
  metric: GoalMetric;
  /** Hours for hours goals, otherwise the plain number. */
  target: number;
  unit?: string;
  /** Cards with these tags or in these skills count, as well as cards linked to the goal. */
  sources: { tagIds: string[]; skillIds: string[] };
  /** Manual goals only: units added for each finished card that counts. */
  perCard?: number;
  entries: GoalEntry[];
  createdAt: number;
  celebrated?: boolean;
  archived?: boolean;
};

/** A finished card that was deleted, kept so its XP and goal progress survive. */
export type FinishedRecord = {
  cardId: string;
  boardId: string;
  cardTitle: string;
  boardTitle: string;
  doneAt?: number;
  skillIds: string[];
  labelIds: string[];
  goalIds: string[];
  checkedItems: number;
};

export type Timer = {
  boardId: string;
  cardId: string;
  boardTitle: string;
  cardTitle: string;
  startedAt: number;
  /** Last time the "still working?" check was answered. */
  checkedAt: number;
};

export type Workspace = {
  labels: Label[];
  boards: Board[];
  activeBoardId: string;
  sessions: Session[];
  timer: Timer | null;
  skills: Skill[];
  goals: Goal[];
  finishedArchive: FinishedRecord[];
  habits: Habit[];
  checkIns: CheckIn[];
  rest: RestSettings;
  profile: Profile;
  journal: JournalEntry[];
  /**
   * Which of your skills count toward each circle's shared goal (by its database id).
   * No skills means all your work counts. Kept with the workspace so every device
   * publishes the same number.
   */
  circleLinks: CircleLink[];
};

export type CircleLink = { goalId: string; skillIds: string[] };

export function uid(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function createBoard(title = 'My board'): Board {
  return {
    id: uid(),
    title,
    color: 'green',
    cards: {},
    columns: ['To do', 'In progress', 'Done'].map((name) => ({
      id: uid(),
      title: name,
      cardIds: [],
      ...(name === 'Done' ? { done: true } : {}),
    })),
  };
}

export function createWorkspace(): Workspace {
  const board = createBoard();
  return { ...emptyExtras(), labels: DEFAULT_LABELS, boards: [board], activeBoardId: board.id, sessions: [], timer: null };
}

/** The parts of a workspace added for skills and goals, empty. */
export function emptyExtras(): Pick<
  Workspace,
  'skills' | 'goals' | 'finishedArchive' | 'habits' | 'checkIns' | 'rest' | 'profile' | 'journal' | 'circleLinks'
> {
  return {
    skills: [],
    goals: [],
    finishedArchive: [],
    habits: [],
    checkIns: [],
    rest: defaultRest(),
    profile: defaultProfile(),
    journal: [],
    circleLinks: [],
  };
}

export function defaultProfile(): Profile {
  return { name: '', emoji: '🌱', bio: '', word: '', intention: '' };
}

export function defaultRest(): RestSettings {
  return { weekdays: [], days: [], weeklyTarget: 3 };
}

/**
 * The column marked as the finish line. Boards saved before columns carried the
 * mark use their last column, once they have more than one, as they always did.
 */
export function doneColumnOf(board: Board): Column | null {
  return (
    board.columns.find((column) => column.done) ??
    (board.columns.length > 1 ? board.columns[board.columns.length - 1] : null)
  );
}

/** Writes the mark onto older boards, so moving their columns around can't change which one is Done. */
export function withDoneColumn(board: Board): Board {
  const done = doneColumnOf(board);
  if (!done || done.done) return board;
  return {
    ...board,
    columns: board.columns.map((column) => (column === done ? { ...column, done: true } : column)),
  };
}

/** The local day a card reached Done, YYYY-MM-DD, or null if it isn't known. */
export function finishedOn(card: Card): string | null {
  return card.doneAt === undefined ? null : toDateKey(new Date(card.doneAt));
}

export function withoutDoneAt(card: Card): Card {
  if (card.doneAt === undefined) return card;
  const rest = { ...card };
  delete rest.doneAt;
  return rest;
}

export function isCardDone(board: Board, cardId: string): boolean {
  return doneColumnOf(board)?.cardIds.includes(cardId) ?? false;
}

export function findCard(workspace: Workspace, cardId: string) {
  for (const board of workspace.boards) {
    const card = board.cards[cardId];
    if (card && Object.hasOwn(board.cards, cardId)) return { board, card };
  }
  return null;
}

export function canSortByDue(board: Board, column: Column): boolean {
  return column.cardIds.length > 1 && column.cardIds.some((id) => board.cards[id]?.due);
}

/** A card to do again: same details, nothing ticked off and no tracked time. */
export function copyOfCard(card: Card): Card {
  return withoutDoneAt({
    ...card,
    id: uid(),
    title: `${card.title} (copy)`,
    pinned: false,
    checklist: card.checklist.map((item) => ({ ...item, id: uid(), done: false })),
  });
}

export function activePins(workspace: Workspace) {
  return workspace.boards.flatMap((board) =>
    Object.values(board.cards)
      .filter((card) => card.pinned && card.due !== null && !isCardDone(board, card.id))
      .map((card) => ({ board, card })),
  );
}
