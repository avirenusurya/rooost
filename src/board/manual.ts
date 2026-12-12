import { toDateKey } from './dates';
import { findCard, uid, type Session, type Workspace } from './types';

/** Time logged with no card sits on this made-up board. */
export const FREE_BOARD_ID = 'free';
export const MAX_MANUAL_SECONDS = 24 * 3600;
export const MAX_FREE_TITLE = 80;
/** A sleep or a closed tab longer than this, while a timer runs, is worth asking about. */
export const AWAY_AFTER_MS = 20 * 60 * 1000;

export type ManualCheck = { error: string | null; overlapSeconds: number };

/**
 * Whether a hand-entered stretch of time can be saved. Overlapping other time is
 * allowed (you may have done two things at once) but the caller should say so.
 */
export function checkManual(
  startedAt: number,
  endedAt: number,
  now: number,
  sessions: Session[],
  ignoreId?: string,
): ManualCheck {
  if (!Number.isFinite(startedAt) || !Number.isFinite(endedAt)) return { error: 'Pick a start and a length.', overlapSeconds: 0 };
  if (endedAt <= startedAt) return { error: 'The end has to be after the start.', overlapSeconds: 0 };
  if (endedAt > now + 60_000) return { error: 'You can’t log time that hasn’t happened yet.', overlapSeconds: 0 };
  if ((endedAt - startedAt) / 1000 > MAX_MANUAL_SECONDS) return { error: 'One entry can be at most 24 hours.', overlapSeconds: 0 };
  if ((endedAt - startedAt) / 1000 < 60) return { error: 'Log at least 1 minute.', overlapSeconds: 0 };
  let overlap = 0;
  for (const session of sessions) {
    if (session.id === ignoreId) continue;
    const from = Math.max(startedAt, session.startedAt);
    const to = Math.min(endedAt, session.endedAt);
    if (to > from) overlap += (to - from) / 1000;
  }
  return { error: null, overlapSeconds: Math.round(overlap) };
}

export type ManualTarget =
  | { kind: 'card'; cardId: string }
  | { kind: 'free'; title: string; skillIds: string[]; labelIds: string[] };

/** A finished session for hand-entered time, with the same snapshots a timer would leave. */
export function manualSession(
  workspace: Workspace,
  target: ManualTarget,
  startedAt: number,
  endedAt: number,
  id = uid(),
): Session | null {
  const base = { id, startedAt, endedAt, seconds: Math.round((endedAt - startedAt) / 1000), manual: true };
  if (target.kind === 'free') {
    const title = target.title.trim().slice(0, MAX_FREE_TITLE);
    if (!title) return null;
    return {
      ...base,
      boardId: FREE_BOARD_ID,
      cardId: `free-${id}`,
      boardTitle: '',
      cardTitle: title,
      labelIds: target.labelIds,
      skillIds: target.skillIds,
      goalIds: [],
      free: true,
    };
  }
  const found = findCard(workspace, target.cardId);
  if (!found) return null;
  return {
    ...base,
    boardId: found.board.id,
    cardId: found.card.id,
    boardTitle: found.board.title,
    cardTitle: found.card.title,
    labelIds: found.card.labelIds,
    skillIds: found.card.skillIds ?? [],
    goalIds: found.card.goalIds ?? [],
  };
}

/** Epoch ms for a local day plus "HH:MM". */
export function atTime(day: string, time: string): number {
  const [year, month, date] = day.split('-').map(Number);
  const [hours, minutes] = time.split(':').map(Number);
  return new Date(year, month - 1, date, hours || 0, minutes || 0).getTime();
}

export function timeOf(at: number): string {
  const date = new Date(at);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

export function dayOf(at: number): string {
  return toDateKey(new Date(at));
}
