import { dateFromKey, toDateKey } from './dates';
import { HABIT_XP, dayValues, isMet } from './habits';
import { SkillIndex } from './skills';
import { eachDay, mondayOf, secondsByCard, withRunningTimer } from './stats';
import { doneColumnOf, finishedOn, type Card, type Workspace } from './types';

export const XP_PER_MINUTE = 1;
export const TASK_XP = 10;
export const CHECK_XP = 2;
export const MAX_CHECK_XP = 20;
/** Cards finished with no time and nothing ticked earn XP for the first this many each day. */
export const QUICK_TASKS_PER_DAY = 10;
export const SKILL_STEP = 50;
export const OVERALL_STEP = 150;

/**
 * One piece of work: part of a session on one day, or one finished card.
 * Skills, tags and goals are the card's live ones while it exists, otherwise the snapshot.
 */
export type WorkEvent = {
  kind: 'time' | 'task' | 'habit';
  cardId: string;
  title: string;
  /** Local day, YYYY-MM-DD, or null when the day isn't known. */
  day: string | null;
  /** For ordering within a day. */
  at: number;
  xp: number;
  /** XP is split evenly across these. Empty means it only counts toward the overall total. */
  skillIds: string[];
  labelIds: string[];
  goalIds: string[];
  /** Time events: seconds on this day. */
  seconds: number;
  /** Task events: earned nothing because of the daily quick-task cap. */
  capped?: boolean;
};

export type XpModel = {
  events: WorkEvent[];
  total: number;
  bySkill: Map<string, number>;
  secondsBySkill: Map<string, number>;
  tasksBySkill: Map<string, number>;
  unlinkedXp: number;
  unlinkedSeconds: number;
  undatedXp: number;
  /** Completion XP of each finished card, for the "+24 XP" note. */
  taskXp: Map<string, WorkEvent>;
};

export function taskXpFor(checkedItems: number): number {
  return TASK_XP + Math.min(MAX_CHECK_XP, CHECK_XP * checkedItems);
}

function checked(card: Card) {
  return card.checklist.filter((item) => item.done).length;
}

/** Everything that earns XP or counts toward goals, from the data as it is now. */
export function workEvents(workspace: Workspace): WorkEvent[] {
  const index = new SkillIndex(workspace.skills);
  const live = new Map<string, Card>();
  for (const board of workspace.boards) {
    for (const card of Object.values(board.cards)) live.set(card.id, card);
  }

  const events: WorkEvent[] = [];
  const lastTracked = new Map<string, number>();

  for (const session of workspace.sessions) {
    lastTracked.set(session.cardId, Math.max(lastTracked.get(session.cardId) ?? 0, session.endedAt));
    const card = live.get(session.cardId);
    const skillIds = card ? index.ofCard(card) : index.effective(session.skillIds, session.labelIds);
    const labelIds = card ? card.labelIds : (session.labelIds ?? []);
    const goalIds = card ? (card.goalIds ?? []) : (session.goalIds ?? []);
    const title = card ? card.title : session.cardTitle;
    eachDay(session, (day, seconds) => {
      if (seconds <= 0) return;
      events.push({
        kind: 'time',
        cardId: session.cardId,
        title,
        day,
        at: session.startedAt,
        xp: (seconds / 60) * XP_PER_MINUTE,
        skillIds,
        labelIds,
        goalIds,
        seconds,
      });
    });
  }

  const tracked = secondsByCard(workspace.sessions);
  const tasks: (WorkEvent & { quick: boolean })[] = [];

  for (const board of workspace.boards) {
    for (const id of doneColumnOf(board)?.cardIds ?? []) {
      const card = board.cards[id];
      if (!card) continue;
      // Cards finished before finish days were kept fall back to the last day they were tracked.
      const approximate = lastTracked.get(card.id);
      const day = finishedOn(card) ?? (approximate === undefined ? null : toDateKey(new Date(approximate)));
      const items = checked(card);
      tasks.push({
        kind: 'task',
        cardId: card.id,
        title: card.title,
        day,
        at: card.doneAt ?? approximate ?? 0,
        xp: taskXpFor(items),
        skillIds: index.ofCard(card),
        labelIds: card.labelIds,
        goalIds: card.goalIds ?? [],
        seconds: 0,
        quick: items === 0 && !tracked.get(card.id),
      });
    }
  }

  const archived = new Set<string>();
  for (const record of workspace.finishedArchive) {
    // A card that is back (an imported backup, say) counts once, as itself.
    if (live.has(record.cardId) || archived.has(record.cardId)) continue;
    archived.add(record.cardId);
    tasks.push({
      kind: 'task',
      cardId: record.cardId,
      title: record.cardTitle,
      day: record.doneAt === undefined ? null : toDateKey(new Date(record.doneAt)),
      at: record.doneAt ?? 0,
      xp: taskXpFor(record.checkedItems),
      skillIds: index.effective(record.skillIds, record.labelIds),
      labelIds: record.labelIds,
      goalIds: record.goalIds,
      seconds: 0,
      quick: record.checkedItems === 0 && !tracked.get(record.cardId),
    });
  }

  // Past the daily allowance, quick cards still count as finished but earn nothing.
  const quickPerDay = new Map<string, number>();
  tasks
    .filter((task) => task.quick && task.day !== null)
    .sort((a, b) => a.at - b.at)
    .forEach((task) => {
      const count = (quickPerDay.get(task.day!) ?? 0) + 1;
      quickPerDay.set(task.day!, count);
      if (count > QUICK_TASKS_PER_DAY) {
        task.xp = 0;
        task.capped = true;
      }
    });

  for (const { quick: _quick, ...task } of tasks) events.push(task);

  // A habit met on a day earns a small, fixed amount, once per day.
  const knownSkills = new Set(workspace.skills.map((skill) => skill.id));
  for (const habit of workspace.habits) {
    const values = dayValues(habit, workspace.checkIns);
    const lastAt = new Map<string, number>();
    for (const checkIn of workspace.checkIns) {
      if (checkIn.habitId === habit.id) lastAt.set(checkIn.day, Math.max(lastAt.get(checkIn.day) ?? 0, checkIn.at));
    }
    for (const [day, value] of values) {
      if (!isMet(habit, value)) continue;
      events.push({
        kind: 'habit',
        cardId: `habit-${habit.id}`,
        title: habit.name,
        day,
        at: lastAt.get(day) ?? 0,
        xp: HABIT_XP,
        skillIds: habit.skillId && knownSkills.has(habit.skillId) ? [habit.skillId] : [],
        labelIds: [],
        goalIds: [],
        seconds: 0,
      });
    }
  }
  return events;
}

export function computeXp(workspace: Workspace): XpModel {
  const events = workEvents(workspace);
  const model: XpModel = {
    events,
    total: 0,
    bySkill: new Map(),
    secondsBySkill: new Map(),
    tasksBySkill: new Map(),
    unlinkedXp: 0,
    unlinkedSeconds: 0,
    undatedXp: 0,
    taskXp: new Map(),
  };
  for (const event of events) {
    model.total += event.xp;
    if (event.day === null) model.undatedXp += event.xp;
    if (event.kind === 'task') model.taskXp.set(event.cardId, event);
    if (event.skillIds.length === 0) {
      model.unlinkedXp += event.xp;
      model.unlinkedSeconds += event.seconds;
      continue;
    }
    const share = event.xp / event.skillIds.length;
    for (const id of event.skillIds) {
      model.bySkill.set(id, (model.bySkill.get(id) ?? 0) + share);
      if (event.kind === 'time') {
        model.secondsBySkill.set(id, (model.secondsBySkill.get(id) ?? 0) + event.seconds);
      } else if (event.kind === 'task') {
        model.tasksBySkill.set(id, (model.tasksBySkill.get(id) ?? 0) + 1);
      }
    }
  }
  return model;
}

/** XP the running timer would add if stopped now, split the same way. */
export function pendingXp(workspace: Workspace, now: number): { xp: number; bySkill: Map<string, number> } {
  const [running] = withRunningTimer([], workspace.timer, now);
  const bySkill = new Map<string, number>();
  if (!running) return { xp: 0, bySkill };
  const xp = (running.seconds / 60) * XP_PER_MINUTE;
  const card = workspace.boards.find((board) => board.cards[running.cardId])?.cards[running.cardId];
  const skillIds = card ? new SkillIndex(workspace.skills).ofCard(card) : [];
  for (const id of skillIds) bySkill.set(id, xp / skillIds.length);
  return { xp, bySkill };
}

export type LevelInfo = {
  level: number;
  /** XP into this level, and how much this level spans. */
  into: number;
  span: number;
  /** Total XP needed for the next level. */
  next: number;
};

/** Level L needs step · L · (L + 1) XP in all: 100, 300, 600… for skills. */
export function levelInfo(xp: number, step = SKILL_STEP): LevelInfo {
  const safe = Math.max(0, xp);
  let level = Math.max(0, Math.floor((Math.sqrt(1 + (4 * safe) / step) - 1) / 2));
  // Square roots can land a hair either side of a boundary.
  while (step * (level + 1) * (level + 2) <= safe) level += 1;
  while (level > 0 && step * level * (level + 1) > safe) level -= 1;
  const floor = step * level * (level + 1);
  const next = step * (level + 1) * (level + 2);
  return { level, into: safe - floor, span: next - floor, next };
}

/* Chart series. Weeks start on Monday, like the heatmap. */

function shareFor(event: WorkEvent, skillId: string): number {
  return event.skillIds.includes(skillId) ? event.xp / event.skillIds.length : 0;
}

export type WeekBucket = { start: Date; total: number; bySkill: Map<string, number>; seconds: number };

export function xpByWeek(events: WorkEvent[], weeks: number, today = new Date()): WeekBucket[] {
  const first = mondayOf(today);
  first.setDate(first.getDate() - (weeks - 1) * 7);
  const buckets: WeekBucket[] = [];
  for (let index = 0; index < weeks; index += 1) {
    const start = new Date(first.getFullYear(), first.getMonth(), first.getDate() + index * 7);
    buckets.push({ start, total: 0, bySkill: new Map(), seconds: 0 });
  }
  const firstKey = toDateKey(first);
  const todayKey = toDateKey(today);
  for (const event of events) {
    if (event.day === null || event.day < firstKey || event.day > todayKey) continue;
    const offset = Math.round((mondayOf(dateFromKey(event.day)).getTime() - first.getTime()) / (7 * 86400000));
    const bucket = buckets[offset];
    if (!bucket) continue;
    bucket.total += event.xp;
    bucket.seconds += event.seconds;
    for (const id of event.skillIds) {
      bucket.bySkill.set(id, (bucket.bySkill.get(id) ?? 0) + event.xp / event.skillIds.length);
    }
  }
  return buckets;
}

export type GrowthRange = '3m' | '12m' | 'all';

export type Growth = {
  /** The start of each bucket. Weekly up to a year, monthly beyond. */
  points: Date[];
  /** Running total of each skill at the end of each bucket. */
  series: Map<string, number[]>;
  monthly: boolean;
};

export function growth(events: WorkEvent[], skillIds: string[], range: GrowthRange, today = new Date()): Growth {
  const dated = events.filter((event) => event.day !== null);
  let start: Date;
  if (range === 'all') {
    const earliest = dated.reduce<string | null>((min, event) => (min === null || event.day! < min ? event.day : min), null);
    start = earliest ? dateFromKey(earliest) : new Date(today);
  } else {
    start = new Date(today.getFullYear(), today.getMonth() - (range === '3m' ? 3 : 12), today.getDate());
  }
  const monthly = today.getTime() - start.getTime() > 366 * 86400000;
  const points: Date[] = [];
  if (monthly) {
    for (let cursor = new Date(start.getFullYear(), start.getMonth(), 1); cursor <= today; ) {
      points.push(cursor);
      cursor = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 1);
    }
  } else {
    for (let cursor = mondayOf(start); cursor <= today; ) {
      points.push(cursor);
      cursor = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + 7);
    }
  }
  if (points.length === 0) points.push(mondayOf(today));

  const boundaries = points.map((_point, index) =>
    toDateKey(index + 1 < points.length ? new Date(points[index + 1].getTime() - 86400000) : today),
  );
  const series = new Map<string, number[]>();
  for (const skillId of skillIds) {
    const values = new Array<number>(points.length).fill(0);
    for (const event of dated) {
      const share = shareFor(event, skillId);
      if (share === 0) continue;
      // Work before the range still counts toward where the line starts.
      const bucket = boundaries.findIndex((end) => event.day! <= end);
      if (bucket >= 0) values[bucket] += share;
    }
    for (let index = 1; index < values.length; index += 1) values[index] += values[index - 1];
    series.set(skillId, values);
  }
  return { points, series, monthly };
}

/** Each skill's XP in the month that starts on `monthStart`. */
export function xpInMonth(events: WorkEvent[], monthStart: Date): Map<string, number> {
  const prefix = toDateKey(monthStart).slice(0, 7);
  const totals = new Map<string, number>();
  for (const event of events) {
    if (event.day === null || !event.day.startsWith(prefix)) continue;
    for (const id of event.skillIds) totals.set(id, (totals.get(id) ?? 0) + event.xp / event.skillIds.length);
  }
  return totals;
}

export type Comparison = {
  weekSeconds: number;
  lastWeekSeconds: number;
  monthTasks: number;
  lastMonthTasks: number;
};

export function compare(events: WorkEvent[], today = new Date()): Comparison {
  const monday = mondayOf(today);
  const lastMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7);
  const thisWeek = toDateKey(monday);
  const lastWeek = toDateKey(lastMonday);
  // Last week up to the same weekday, so a Tuesday isn't compared with a whole week.
  const sameDayLastWeek = toDateKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 7));
  const month = toDateKey(today).slice(0, 7);
  const lastMonthDate = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  const lastMonth = toDateKey(lastMonthDate).slice(0, 7);
  const lastMonthCutoff = toDateKey(
    new Date(lastMonthDate.getFullYear(), lastMonthDate.getMonth(), Math.min(today.getDate(), 31)),
  );
  const todayKey = toDateKey(today);

  const result: Comparison = { weekSeconds: 0, lastWeekSeconds: 0, monthTasks: 0, lastMonthTasks: 0 };
  for (const event of events) {
    const day = event.day;
    if (day === null) continue;
    if (event.kind === 'time') {
      if (day >= thisWeek && day <= todayKey) result.weekSeconds += event.seconds;
      else if (day >= lastWeek && day <= sameDayLastWeek) result.lastWeekSeconds += event.seconds;
    } else if (event.kind !== 'task') {
      continue;
    } else if (day.startsWith(month) && day <= todayKey) {
      result.monthTasks += 1;
    } else if (day.startsWith(lastMonth) && day <= lastMonthCutoff) {
      result.lastMonthTasks += 1;
    }
  }
  return result;
}

/** "+18%", "new this week", or null when there's nothing to compare. */
export function changeText(now: number, before: number): string | null {
  if (now === 0 && before === 0) return null;
  if (before === 0) return 'new';
  const change = Math.round(((now - before) / before) * 100);
  return change === 0 ? 'same as' : `${change > 0 ? '+' : '−'}${Math.abs(change)}%`;
}

export function formatXp(xp: number): string {
  return Math.floor(xp).toLocaleString();
}
