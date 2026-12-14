import { dateKeyFromToday } from './dates';
import { MAX_CARD_GOALS, MAX_GOAL_ENTRIES, MAX_GOAL_TITLE, MAX_GOAL_UNIT, MAX_PER_CARD } from './goals';
import { LABEL_COLORS, MAX_TAG_NAME } from './labels';
import { MAX_JOURNAL_TEXT } from './profile';
import { MAX_CARD_SKILLS, MAX_SKILL_ICON, MAX_SKILL_NAME, MAX_SKILLS, sameName } from './skills';
import {
  BOARD_COLORS,
  uid,
  withDoneColumn,
  type Board,
  type BoardColor,
  type Card,
  type CheckIn,
  type ChecklistItem,
  type Column,
  type FinishedRecord,
  type Goal,
  type GoalEntry,
  type GoalMetric,
  type Habit,
  type HabitKind,
  type JournalEntry,
  type Label,
  type Profile,
  type RestSettings,
  type LabelColor,
  type Session,
  type Skill,
  type Workspace,
} from './types';

const APP = 'rooost';
const FORMAT_VERSION = 6;
const MAX_IMPORTED_JOURNAL = 3000;
const MAX_IMPORTED_HABITS = 50;
const MAX_IMPORTED_CHECKINS = 100000;
const HABIT_KINDS: HabitKind[] = ['check', 'count', 'number'];
const MAX_IMPORTED_SKILLS = 50;
const MAX_IMPORTED_GOALS = 200;
const MAX_IMPORTED_RECORDS = 20000;
const MAX_ENTRY_NOTE = 200;
const GOAL_METRICS: GoalMetric[] = ['tasks', 'hours', 'xp', 'manual'];
const MAX_IMPORTED_LABELS = 50;
const MAX_IMPORT_BYTES = 4 * 1024 * 1024;
const MAX_SESSION_MS = 31 * 86400000;

const DAMAGED = 'This file looks damaged, so nothing was imported';
const NOT_OURS = 'That is not a rooost export file';

export type ImportData = {
  boards: Board[];
  sessions: Session[];
  labels: Label[];
  skills: Skill[];
  goals: Goal[];
  finishedArchive: FinishedRecord[];
  habits: Habit[];
  checkIns: CheckIn[];
  rest: RestSettings | null;
  profile: Profile | null;
  journal: JournalEntry[];
};

export type ImportResult = ({ ok: true } & ImportData) | { ok: false; error: string };

export function downloadBackup(workspace: Workspace) {
  const payload = {
    app: APP,
    version: FORMAT_VERSION,
    exportedAt: new Date().toISOString(),
    labels: workspace.labels,
    boards: workspace.boards,
    sessions: workspace.sessions,
    skills: workspace.skills,
    goals: workspace.goals,
    finishedArchive: workspace.finishedArchive,
    habits: workspace.habits,
    checkIns: workspace.checkIns,
    rest: workspace.rest,
    profile: workspace.profile,
    journal: workspace.journal,
  };
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = `${APP}-backup-${dateKeyFromToday(0)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 200;
}

function isIdList(value: unknown): value is string[] {
  return Array.isArray(value) && value.length <= 200 && value.every(isId);
}

function isOptionalIdList(value: unknown) {
  return value === undefined || isIdList(value);
}

function isTime(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 8.64e15;
}

function isDateKey(value: string) {
  const match = /^(\d{4,6})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [year, month, day] = match.slice(1).map(Number);
  return (
    month >= 1 && month <= 12 && day >= 1 && day <= 31 && !Number.isNaN(new Date(year, month - 1, day).getTime())
  );
}

function readLabel(value: unknown): Label | null {
  const label = asRecord(value);
  if (
    !label ||
    !isId(label.id) ||
    typeof label.name !== 'string' ||
    label.name.trim() === '' ||
    label.name.length > MAX_TAG_NAME ||
    !LABEL_COLORS.includes(label.color as LabelColor)
  ) {
    return null;
  }
  return { id: label.id, name: label.name, color: label.color as LabelColor };
}

function readChecklistItem(value: unknown): ChecklistItem | null {
  const item = asRecord(value);
  if (!item || !isId(item.id) || typeof item.text !== 'string' || typeof item.done !== 'boolean') {
    return null;
  }
  return { id: item.id, text: item.text, done: item.done };
}

function readCard(value: unknown): Card | null {
  const card = asRecord(value);
  if (
    !card ||
    !isId(card.id) ||
    typeof card.title !== 'string' ||
    card.title.trim() === '' ||
    typeof card.description !== 'string' ||
    !Array.isArray(card.labelIds) ||
    !card.labelIds.every(isId) ||
    !(card.due === null || (typeof card.due === 'string' && isDateKey(card.due))) ||
    !(card.pinned === undefined || typeof card.pinned === 'boolean') ||
    !Array.isArray(card.checklist) ||
    !isOptionalIdList(card.skillIds) ||
    !isOptionalIdList(card.goalIds)
  ) {
    return null;
  }

  const checklist = card.checklist.map(readChecklistItem);
  if (checklist.includes(null)) return null;
  const items = checklist as ChecklistItem[];
  if (new Set(items.map((item) => item.id)).size !== items.length) return null;

  return {
    id: card.id,
    title: card.title,
    description: card.description,
    labelIds: card.labelIds as string[],
    due: card.due,
    checklist: items,
    pinned: card.pinned === true,
    // Added later, so a missing or unreadable time just means "finished on an unknown day".
    ...(isTime(card.doneAt) ? { doneAt: card.doneAt } : {}),
    skillIds: [...new Set((card.skillIds as string[] | undefined) ?? [])].slice(0, MAX_CARD_SKILLS),
    goalIds: [...new Set((card.goalIds as string[] | undefined) ?? [])].slice(0, MAX_CARD_GOALS),
  };
}

function readColumn(value: unknown): Column | null {
  const column = asRecord(value);
  if (
    !column ||
    !isId(column.id) ||
    typeof column.title !== 'string' ||
    column.title.trim() === '' ||
    !Array.isArray(column.cardIds) ||
    !column.cardIds.every(isId)
  ) {
    return null;
  }
  return {
    id: column.id,
    title: column.title,
    cardIds: column.cardIds as string[],
    ...(column.done === true ? { done: true } : {}),
  };
}

export function readBoard(value: unknown): Board | null {
  const board = asRecord(value);
  const rawCards = board && asRecord(board.cards);
  if (
    !board ||
    !rawCards ||
    !isId(board.id) ||
    typeof board.title !== 'string' ||
    board.title.trim() === '' ||
    !Array.isArray(board.columns) ||
    !(board.color === undefined || BOARD_COLORS.includes(board.color as BoardColor)) ||
    !isOptionalIdList(board.defaultSkillIds)
  ) {
    return null;
  }

  const entries: [string, Card][] = [];
  for (const [key, rawCard] of Object.entries(rawCards)) {
    const card = readCard(rawCard);
    if (!card || card.id !== key) return null;
    entries.push([key, card]);
  }
  const cards = Object.fromEntries(entries);

  const columns: Column[] = [];
  const columnIds = new Set<string>();
  const placedCards = new Set<string>();
  for (const rawColumn of board.columns) {
    const column = readColumn(rawColumn);
    if (!column || columnIds.has(column.id) || Object.hasOwn(cards, column.id)) return null;
    columnIds.add(column.id);
    for (const id of column.cardIds) {
      if (!Object.hasOwn(cards, id) || placedCards.has(id)) return null;
      placedCards.add(id);
    }
    // Only one finish line: if a file marks more, the first one counts.
    const extraDone = column.done && columns.some((item) => item.done);
    columns.push(extraDone ? { id: column.id, title: column.title, cardIds: column.cardIds } : column);
  }
  if (placedCards.size !== entries.length) return null;

  return withDoneColumn({
    id: board.id,
    title: board.title,
    color: (board.color as BoardColor | undefined) ?? 'green',
    columns,
    cards,
    ...(board.defaultSkillIds ? { defaultSkillIds: board.defaultSkillIds as string[] } : {}),
  });
}

function readSession(value: unknown): Session | null {
  const session = asRecord(value);
  if (
    !session ||
    !isId(session.id) ||
    !isId(session.boardId) ||
    !isId(session.cardId) ||
    typeof session.boardTitle !== 'string' ||
    typeof session.cardTitle !== 'string' ||
    !isTime(session.startedAt) ||
    !isTime(session.endedAt) ||
    typeof session.seconds !== 'number' ||
    !Number.isInteger(session.seconds) ||
    session.seconds < 0 ||
    session.endedAt < session.startedAt ||
    session.endedAt - session.startedAt > MAX_SESSION_MS ||
    !isOptionalIdList(session.labelIds) ||
    !isOptionalIdList(session.skillIds) ||
    !isOptionalIdList(session.goalIds)
  ) {
    return null;
  }
  return {
    id: session.id,
    boardId: session.boardId,
    cardId: session.cardId,
    boardTitle: session.boardTitle,
    cardTitle: session.cardTitle,
    startedAt: session.startedAt,
    endedAt: session.endedAt,
    seconds: session.seconds,
    labelIds: (session.labelIds as string[] | undefined) ?? [],
    skillIds: (session.skillIds as string[] | undefined) ?? [],
    goalIds: (session.goalIds as string[] | undefined) ?? [],
    ...(session.manual === true ? { manual: true } : {}),
    ...(session.free === true ? { free: true } : {}),
  };
}

function isDayKey(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function readHabit(value: unknown): Habit | null {
  const habit = asRecord(value);
  if (
    !habit ||
    !isId(habit.id) ||
    typeof habit.name !== 'string' ||
    habit.name.trim().length === 0 ||
    habit.name.length > 100 ||
    !HABIT_KINDS.includes(habit.kind as HabitKind) ||
    typeof habit.target !== 'number' ||
    !Number.isFinite(habit.target) ||
    typeof habit.perWeek !== 'number' ||
    !isTime(habit.createdAt) ||
    (habit.icon !== undefined && typeof habit.icon !== 'string') ||
    (habit.unit !== undefined && typeof habit.unit !== 'string') ||
    (habit.skillId !== undefined && !isId(habit.skillId))
  ) {
    return null;
  }
  return {
    id: habit.id,
    name: habit.name.slice(0, 100),
    kind: habit.kind as HabitKind,
    target: Math.min(1000, Math.max(1, Math.round(habit.target))),
    perWeek: Math.min(7, Math.max(1, Math.round(habit.perWeek))),
    createdAt: habit.createdAt,
    ...(typeof habit.icon === 'string' && habit.icon ? { icon: habit.icon.slice(0, 16) } : {}),
    ...(typeof habit.unit === 'string' && habit.unit ? { unit: habit.unit.slice(0, 24) } : {}),
    ...(typeof habit.skillId === 'string' ? { skillId: habit.skillId } : {}),
    ...(habit.archived === true ? { archived: true } : {}),
  };
}

function readCheckIn(value: unknown): CheckIn | null {
  const checkIn = asRecord(value);
  if (
    !checkIn ||
    !isId(checkIn.id) ||
    !isId(checkIn.habitId) ||
    !isDayKey(checkIn.day) ||
    typeof checkIn.value !== 'number' ||
    !Number.isFinite(checkIn.value) ||
    Math.abs(checkIn.value) > 1e6 ||
    !isTime(checkIn.at)
  ) {
    return null;
  }
  return { id: checkIn.id, habitId: checkIn.habitId, day: checkIn.day, value: checkIn.value, at: checkIn.at };
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : '');

function readProfile(value: unknown): Profile | null {
  const profile = asRecord(value);
  if (!profile || typeof profile.name !== 'string' || typeof profile.emoji !== 'string') return null;
  return {
    name: text(profile.name, 60),
    emoji: text(profile.emoji, 16) || '🌱',
    bio: text(profile.bio, 160),
    word: text(profile.word, 30),
    intention: text(profile.intention, 300),
  };
}

function readJournal(value: unknown): JournalEntry | null {
  const entry = asRecord(value);
  const prompts = asRecord(entry?.prompts);
  if (
    !entry ||
    !isId(entry.id) ||
    !isDayKey(entry.day) ||
    (entry.kind !== 'day' && entry.kind !== 'area') ||
    typeof entry.text !== 'string' ||
    entry.text.length > MAX_JOURNAL_TEXT ||
    !prompts ||
    !isTime(entry.updatedAt) ||
    (entry.areaId !== undefined && !isId(entry.areaId)) ||
    (entry.rating !== undefined && !(Number.isInteger(entry.rating) && (entry.rating as number) >= 1 && (entry.rating as number) <= 5))
  ) {
    return null;
  }
  const kept: JournalEntry['prompts'] = {};
  for (const key of ['win', 'lesson', 'grateful'] as const) {
    if (typeof prompts[key] === 'string' && prompts[key]) kept[key] = (prompts[key] as string).slice(0, 1000);
  }
  return {
    id: entry.id,
    day: entry.day,
    kind: entry.kind,
    text: entry.text,
    prompts: kept,
    updatedAt: entry.updatedAt,
    ...(typeof entry.areaId === 'string' ? { areaId: entry.areaId } : {}),
    ...(typeof entry.rating === 'number' ? { rating: entry.rating } : {}),
  };
}

function readRest(value: unknown): RestSettings | null {
  const rest = asRecord(value);
  if (
    !rest ||
    !Array.isArray(rest.weekdays) ||
    !rest.weekdays.every((day) => Number.isInteger(day) && day >= 0 && day <= 6) ||
    !Array.isArray(rest.days) ||
    rest.days.length > 2000 ||
    !rest.days.every(isDayKey) ||
    typeof rest.weeklyTarget !== 'number'
  ) {
    return null;
  }
  return {
    weekdays: [...new Set(rest.weekdays as number[])],
    days: [...new Set(rest.days as string[])],
    weeklyTarget: Math.min(7, Math.max(1, Math.round(rest.weeklyTarget))),
  };
}

function readSkill(value: unknown): Skill | null {
  const skill = asRecord(value);
  if (
    !skill ||
    !isId(skill.id) ||
    typeof skill.name !== 'string' ||
    skill.name.trim() === '' ||
    skill.name.length > MAX_SKILL_NAME ||
    !LABEL_COLORS.includes(skill.color as LabelColor) ||
    !(skill.icon === undefined || (typeof skill.icon === 'string' && skill.icon.length <= MAX_SKILL_ICON)) ||
    !isIdList(skill.tagIds) ||
    !(skill.archived === undefined || typeof skill.archived === 'boolean') ||
    !(skill.celebratedLevel === undefined || (Number.isInteger(skill.celebratedLevel) && (skill.celebratedLevel as number) >= 0))
  ) {
    return null;
  }
  return {
    id: skill.id,
    name: skill.name,
    color: skill.color as LabelColor,
    ...(skill.icon ? { icon: skill.icon as string } : {}),
    tagIds: skill.tagIds,
    ...(skill.archived ? { archived: true } : {}),
    celebratedLevel: (skill.celebratedLevel as number | undefined) ?? 0,
  };
}

function readEntry(value: unknown, year: number): GoalEntry | null {
  const entry = asRecord(value);
  if (
    !entry ||
    !isId(entry.id) ||
    typeof entry.day !== 'string' ||
    !isDateKey(entry.day) ||
    !entry.day.startsWith(`${year}-`) ||
    typeof entry.amount !== 'number' ||
    !Number.isFinite(entry.amount) ||
    Math.abs(entry.amount) > 1e9 ||
    !(entry.note === undefined || (typeof entry.note === 'string' && entry.note.length <= MAX_ENTRY_NOTE))
  ) {
    return null;
  }
  return { id: entry.id, day: entry.day, amount: entry.amount, ...(entry.note ? { note: entry.note as string } : {}) };
}

function readGoal(value: unknown): Goal | null {
  const goal = asRecord(value);
  const sources = goal && asRecord(goal.sources);
  if (
    !goal ||
    !sources ||
    !isId(goal.id) ||
    !Number.isInteger(goal.year) ||
    (goal.year as number) < 2000 ||
    (goal.year as number) > 2200 ||
    typeof goal.title !== 'string' ||
    goal.title.trim() === '' ||
    goal.title.length > MAX_GOAL_TITLE ||
    typeof goal.startDay !== 'string' ||
    !isDateKey(goal.startDay) ||
    !goal.startDay.startsWith(`${goal.year as number}-`) ||
    !GOAL_METRICS.includes(goal.metric as GoalMetric) ||
    typeof goal.target !== 'number' ||
    !Number.isFinite(goal.target) ||
    goal.target <= 0 ||
    !(goal.unit === undefined || (typeof goal.unit === 'string' && goal.unit.length <= MAX_GOAL_UNIT)) ||
    !isIdList(sources.tagIds) ||
    !isIdList(sources.skillIds) ||
    !(
      goal.perCard === undefined ||
      (typeof goal.perCard === 'number' && Number.isFinite(goal.perCard) && goal.perCard > 0 && goal.perCard <= MAX_PER_CARD)
    ) ||
    !Array.isArray(goal.entries) ||
    goal.entries.length > MAX_GOAL_ENTRIES ||
    !isTime(goal.createdAt) ||
    !(goal.celebrated === undefined || typeof goal.celebrated === 'boolean') ||
    !(goal.archived === undefined || typeof goal.archived === 'boolean')
  ) {
    return null;
  }
  const entries = goal.entries.map((entry) => readEntry(entry, goal.year as number));
  if (entries.includes(null)) return null;
  return {
    id: goal.id,
    year: goal.year as number,
    title: goal.title,
    startDay: goal.startDay,
    metric: goal.metric as GoalMetric,
    target: goal.target,
    ...(goal.unit ? { unit: goal.unit as string } : {}),
    sources: { tagIds: sources.tagIds, skillIds: sources.skillIds },
    ...(goal.perCard === undefined ? {} : { perCard: goal.perCard as number }),
    entries: entries as GoalEntry[],
    createdAt: goal.createdAt,
    ...(goal.celebrated ? { celebrated: true } : {}),
    ...(goal.archived ? { archived: true } : {}),
  };
}

function readRecord(value: unknown): FinishedRecord | null {
  const record = asRecord(value);
  if (
    !record ||
    !isId(record.cardId) ||
    !isId(record.boardId) ||
    typeof record.cardTitle !== 'string' ||
    typeof record.boardTitle !== 'string' ||
    !(record.doneAt === undefined || isTime(record.doneAt)) ||
    !isIdList(record.skillIds) ||
    !isIdList(record.labelIds) ||
    !isIdList(record.goalIds) ||
    !Number.isInteger(record.checkedItems) ||
    (record.checkedItems as number) < 0
  ) {
    return null;
  }
  return {
    cardId: record.cardId,
    boardId: record.boardId,
    cardTitle: record.cardTitle,
    boardTitle: record.boardTitle,
    ...(record.doneAt === undefined ? {} : { doneAt: record.doneAt as number }),
    skillIds: record.skillIds,
    labelIds: record.labelIds,
    goalIds: record.goalIds,
    checkedItems: record.checkedItems as number,
  };
}

/** Reads an optional list, all or nothing. Missing (older files) reads as empty. */
function readList<T>(value: unknown, max: number, read: (item: unknown) => T | null): T[] | null {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > max) return null;
  const items = value.map(read);
  return items.includes(null) ? null : (items as T[]);
}

/** Card links to skills or goals the file doesn't have are dropped; snapshots keep theirs. */
function withKnownLinks(boards: Board[], skills: Skill[], goals: Goal[]): Board[] {
  const skillIds = new Set(skills.map((skill) => skill.id));
  const goalIds = new Set(goals.map((goal) => goal.id));
  return boards.map((board) => ({
    ...board,
    ...(board.defaultSkillIds ? { defaultSkillIds: board.defaultSkillIds.filter((id) => skillIds.has(id)) } : {}),
    cards: Object.fromEntries(
      Object.entries(board.cards).map(([id, card]) => [
        id,
        {
          ...card,
          skillIds: (card.skillIds ?? []).filter((skillId) => skillIds.has(skillId)),
          goalIds: (card.goalIds ?? []).filter((goalId) => goalIds.has(goalId)),
        },
      ]),
    ),
  }));
}

export async function readBackupFile(file: File): Promise<ImportResult> {
  if (file.size > MAX_IMPORT_BYTES) return { ok: false, error: 'This file is too large to import' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(await file.text());
  } catch {
    return { ok: false, error: NOT_OURS };
  }

  const envelope = asRecord(parsed);
  if (!envelope || envelope.app !== APP || typeof envelope.version !== 'number' || envelope.version < 1) {
    return { ok: false, error: NOT_OURS };
  }
  if (envelope.version > FORMAT_VERSION) {
    return { ok: false, error: 'This file came from a newer version of rooost' };
  }

  if (envelope.version === 1) {
    const board = readBoard(envelope.board);
    return board
      ? { ok: true, boards: withKnownLinks([board], [], []), sessions: [], labels: [], skills: [], goals: [], finishedArchive: [], habits: [], checkIns: [], rest: null, profile: null, journal: [] }
      : { ok: false, error: DAMAGED };
  }

  if (!Array.isArray(envelope.boards) || envelope.boards.length === 0 || !Array.isArray(envelope.sessions)) {
    return { ok: false, error: DAMAGED };
  }

  const rawLabels = envelope.version >= 3 ? envelope.labels : [];
  if (!Array.isArray(rawLabels) || rawLabels.length > MAX_IMPORTED_LABELS) {
    return { ok: false, error: DAMAGED };
  }

  const boards = envelope.boards.map(readBoard);
  const sessions = envelope.sessions.map(readSession);
  const labels = rawLabels.map(readLabel);
  if (boards.includes(null) || sessions.includes(null) || labels.includes(null)) {
    return { ok: false, error: DAMAGED };
  }
  const validBoards = boards as Board[];
  const validSessions = sessions as Session[];
  const validLabels = labels as Label[];
  if (
    new Set(validBoards.map((board) => board.id)).size !== validBoards.length ||
    new Set(validSessions.map((session) => session.id)).size !== validSessions.length ||
    new Set(validLabels.map((label) => label.id)).size !== validLabels.length
  ) {
    return { ok: false, error: DAMAGED };
  }

  const skills = envelope.version >= 4 ? readList(envelope.skills, MAX_IMPORTED_SKILLS, readSkill) : [];
  const goals = envelope.version >= 4 ? readList(envelope.goals, MAX_IMPORTED_GOALS, readGoal) : [];
  const finishedArchive =
    envelope.version >= 4 ? readList(envelope.finishedArchive, MAX_IMPORTED_RECORDS, readRecord) : [];
  const habits = envelope.version >= 5 ? readList(envelope.habits, MAX_IMPORTED_HABITS, readHabit) : [];
  const checkIns = envelope.version >= 5 ? readList(envelope.checkIns, MAX_IMPORTED_CHECKINS, readCheckIn) : [];
  const rest = envelope.version >= 5 ? readRest(envelope.rest) : null;
  const profile = envelope.version >= 6 ? readProfile(envelope.profile) : null;
  const journal = envelope.version >= 6 ? readList(envelope.journal, MAX_IMPORTED_JOURNAL, readJournal) : [];
  if (
    !skills ||
    !goals ||
    !finishedArchive ||
    !habits ||
    !checkIns ||
    !journal ||
    new Set(habits.map((habit) => habit.id)).size !== habits.length ||
    new Set(skills.map((skill) => skill.id)).size !== skills.length ||
    new Set(goals.map((goal) => goal.id)).size !== goals.length
  ) {
    return { ok: false, error: DAMAGED };
  }

  return {
    ok: true,
    boards: withKnownLinks(validBoards, skills, goals),
    sessions: validSessions,
    labels: validLabels,
    skills,
    goals,
    finishedArchive,
    habits,
    // Check-ins for a habit the file doesn't have can't be shown, so they're dropped.
    checkIns: checkIns.filter((checkIn) => habits.some((habit) => habit.id === checkIn.habitId)),
    rest,
    profile,
    journal,
  };
}

function idsIn(board: Board): string[] {
  return [board.id, ...board.columns.map((column) => column.id), ...Object.keys(board.cards)];
}

/** Gives a board new ids, returning the old-to-new mapping for its sessions. */
function withFreshIds(board: Board) {
  const cardIds = new Map(Object.keys(board.cards).map((id) => [id, uid()]));
  const remapped: Board = {
    id: uid(),
    title: board.title,
    color: board.color,
    columns: board.columns.map((column) => ({
      id: uid(),
      title: column.title,
      cardIds: column.cardIds.map((id) => cardIds.get(id)!),
      ...(column.done ? { done: true } : {}),
    })),
    cards: Object.fromEntries(
      Object.values(board.cards).map((card) => {
        const id = cardIds.get(card.id)!;
        return [id, { ...card, id, checklist: card.checklist.map((item) => ({ ...item, id: uid() })) }];
      }),
    ),
  };
  return { board: remapped, cardIds };
}

/**
 * Importing only ever adds. Boards that clash become copies, and sessions already
 * present are skipped, so restoring the same backup twice can't inflate your hours.
 */
export function mergeImport(workspace: Workspace, incoming: ImportData) {
  const { boards, sessions, labels } = incoming;
  // A tag with the same name as one you already have folds into yours.
  const labelIds = new Set(workspace.labels.map((label) => label.id));
  const labelNames = new Map(workspace.labels.map((label) => [label.name.toLowerCase(), label.id]));
  const relabelled = new Map<string, string>();
  const newLabels: Label[] = [];
  for (const label of labels) {
    if (labelIds.has(label.id)) continue;
    const sameName = labelNames.get(label.name.toLowerCase());
    if (sameName) {
      relabelled.set(label.id, sameName);
      continue;
    }
    newLabels.push(label);
    labelIds.add(label.id);
    labelNames.set(label.name.toLowerCase(), label.id);
  }
  const relabel = (ids: string[]) => [...new Set(ids.map((id) => relabelled.get(id) ?? id))];

  // Skills work the same way: one you already have, by id or by name, absorbs the incoming one.
  const reskilled = new Map<string, string>();
  const newSkills: Skill[] = [];
  const skillIds = new Set(workspace.skills.map((skill) => skill.id));
  let activeCount = workspace.skills.filter((skill) => !skill.archived).length;
  for (const skill of incoming.skills) {
    if (skillIds.has(skill.id)) continue;
    const same = [...workspace.skills, ...newSkills].find((item) => sameName(item.name, skill.name));
    if (same) {
      reskilled.set(skill.id, same.id);
      continue;
    }
    // Past the limit, extra skills arrive archived, so nothing is lost and the limit holds.
    const archived = skill.archived || activeCount >= MAX_SKILLS;
    if (!archived) activeCount += 1;
    newSkills.push({ ...skill, tagIds: relabel(skill.tagIds), ...(archived ? { archived: true } : {}) });
    skillIds.add(skill.id);
  }
  const reskill = (ids: string[] | undefined) => [...new Set((ids ?? []).map((id) => reskilled.get(id) ?? id))];

  const goalIds = new Set(workspace.goals.map((goal) => goal.id));
  const newGoals = incoming.goals
    .filter((goal) => !goalIds.has(goal.id))
    .map((goal) => ({
      ...goal,
      sources: { tagIds: relabel(goal.sources.tagIds), skillIds: reskill(goal.sources.skillIds) },
    }));

  const onlyBoard = workspace.boards.length === 1 ? workspace.boards[0] : null;
  const replacesEmptyStart =
    onlyBoard !== null && Object.keys(onlyBoard.cards).length === 0 && workspace.timer === null;
  const existing = replacesEmptyStart ? [] : workspace.boards;

  const usedIds = new Set(existing.flatMap(idsIn));
  const usedTitles = new Set(existing.map((board) => board.title));
  const sessionIds = new Set(workspace.sessions.map((session) => session.id));
  const remaps = new Map<string, { boardId: string; cardIds: Map<string, string> }>();

  const added = boards.map((incoming) => {
    let board = incoming;
    if (idsIn(incoming).some((id) => usedIds.has(id))) {
      const fresh = withFreshIds(incoming);
      board = fresh.board;
      remaps.set(incoming.id, { boardId: board.id, cardIds: fresh.cardIds });
    }
    let title = board.title;
    while (usedTitles.has(title)) title = `${title} (copy)`;
    board = {
      ...board,
      title,
      ...(board.defaultSkillIds ? { defaultSkillIds: reskill(board.defaultSkillIds) } : {}),
      cards: Object.fromEntries(
        Object.entries(board.cards).map(([id, card]) => [
          id,
          { ...card, labelIds: relabel(card.labelIds), skillIds: reskill(card.skillIds) },
        ]),
      ),
    };
    usedTitles.add(title);
    idsIn(board).forEach((id) => usedIds.add(id));
    return board;
  });

  const newSessions = sessions
    .filter((session) => !sessionIds.has(session.id))
    .map((session) => {
      const tagged = { ...session, labelIds: relabel(session.labelIds ?? []), skillIds: reskill(session.skillIds) };
      const remap = remaps.get(session.boardId);
      if (!remap) return tagged;
      return {
        ...tagged,
        boardId: remap.boardId,
        cardId: remap.cardIds.get(session.cardId) ?? session.cardId,
      };
    });

  const archivedIds = new Set(workspace.finishedArchive.map((record) => record.cardId));
  const newRecords = incoming.finishedArchive
    .map((record) => {
      const remap = remaps.get(record.boardId);
      return {
        ...record,
        labelIds: relabel(record.labelIds),
        skillIds: reskill(record.skillIds),
        ...(remap
          ? { boardId: remap.boardId, cardId: remap.cardIds.get(record.cardId) ?? record.cardId }
          : {}),
      };
    })
    .filter((record) => {
      if (archivedIds.has(record.cardId)) return false;
      archivedIds.add(record.cardId);
      return true;
    });

  // Habits fold by id or by name, like skills; check-ins are added once each.
  const rehabit = new Map<string, string>();
  const newHabits: Habit[] = [];
  const habitNames = new Map(workspace.habits.map((habit) => [habit.name.trim().toLowerCase(), habit.id]));
  const habitIds = new Set(workspace.habits.map((habit) => habit.id));
  for (const habit of incoming.habits) {
    if (habitIds.has(habit.id)) continue;
    const sameName = habitNames.get(habit.name.trim().toLowerCase());
    if (sameName) {
      rehabit.set(habit.id, sameName);
      continue;
    }
    const skillId = habit.skillId ? reskill([habit.skillId])[0] : undefined;
    newHabits.push({ ...habit, ...(skillId ? { skillId } : {}) });
    habitIds.add(habit.id);
    habitNames.set(habit.name.trim().toLowerCase(), habit.id);
  }
  const checkInIds = new Set(workspace.checkIns.map((checkIn) => checkIn.id));
  const newCheckIns = incoming.checkIns
    .filter((checkIn) => !checkInIds.has(checkIn.id))
    .map((checkIn) => ({ ...checkIn, habitId: rehabit.get(checkIn.habitId) ?? checkIn.habitId }));
  // Your own weekly target and rest weekdays stay; days off from the file are added.
  const rest: RestSettings = incoming.rest
    ? { ...workspace.rest, days: [...new Set([...workspace.rest.days, ...incoming.rest.days])] }
    : workspace.rest;

  // Your own profile stays; one from the file only fills in a profile you never set up.
  const profile = workspace.profile.name || !incoming.profile ? workspace.profile : incoming.profile;
  const journalIds = new Set(workspace.journal.map((entry) => entry.id));
  const newJournal = incoming.journal.filter((entry) => !journalIds.has(entry.id));

  const merged: Workspace = {
    ...workspace,
    labels: [...workspace.labels, ...newLabels],
    boards: [...existing, ...added],
    activeBoardId: added[0]?.id ?? workspace.activeBoardId,
    sessions: [...workspace.sessions, ...newSessions],
    skills: [...workspace.skills, ...newSkills],
    goals: [...workspace.goals, ...newGoals],
    finishedArchive: [...workspace.finishedArchive, ...newRecords],
    habits: [...workspace.habits, ...newHabits],
    checkIns: [...workspace.checkIns, ...newCheckIns],
    rest,
    profile,
    journal: [...workspace.journal, ...newJournal],
  };
  return { workspace: merged, boardCount: added.length, sessionCount: newSessions.length };
}
