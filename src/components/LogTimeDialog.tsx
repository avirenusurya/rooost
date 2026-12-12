import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { dateKeyFromToday, formatDuration } from '../board/dates';
import { dotColor } from '../board/labels';
import { atTime, checkManual, dayOf, manualSession, MAX_FREE_TITLE, timeOf, type ManualTarget } from '../board/manual';
import { activeSkills } from '../board/skills';
import type { Session, Workspace } from '../board/types';
import { DatePicker } from './DatePicker';

export type LogTimeStart =
  | { mode: 'new'; cardId?: string; day?: string }
  | { mode: 'edit'; session: Session };

type LogTimeDialogProps = {
  workspace: Workspace;
  start: LogTimeStart;
  onAdd: (session: Session) => void;
  onUpdate: (id: string, patch: Pick<Session, 'startedAt' | 'endedAt' | 'seconds'>) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
};

const MAX_SKILLS_PICKED = 3;

/**
 * The last hour when logging for today (never before midnight, so it can't spill into
 * yesterday or the future), and a 9 o'clock hour for an earlier day.
 */
function suggestedStart(day: string | undefined, todayKey: string) {
  const now = Date.now();
  if (day && day < todayKey) return { day, time: '09:00', seconds: 3600 };
  const midnight = atTime(todayKey, '00:00');
  const from = Math.max(midnight, now - 3600_000);
  // Rounded down to the minute so the end is never past now.
  const seconds = Math.max(60, Math.floor((now - from) / 60_000) * 60);
  return { day: todayKey, time: timeOf(from), seconds };
}

/** Add time you didn't run a timer for, or fix the times of time you did. */
export function LogTimeDialog({ workspace, start, onAdd, onUpdate, onDelete, onClose }: LogTimeDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const editing = start.mode === 'edit' ? start.session : null;
  const todayKey = dateKeyFromToday(0);

  const cards = useMemo(
    () =>
      workspace.boards.flatMap((board) =>
        board.columns.flatMap((column) =>
          column.cardIds.map((id) => board.cards[id]).filter(Boolean).map((card) => ({ board, card })),
        ),
      ),
    [workspace.boards],
  );
  const initialCard = start.mode === 'new' ? (start.cardId ?? '') : '';
  const [target, setTarget] = useState<'card' | 'free'>(
    editing ? (editing.free ? 'free' : 'card') : initialCard || cards.length > 0 ? 'card' : 'free',
  );
  const [cardId, setCardId] = useState(initialCard || cards[0]?.card.id || '');
  const [title, setTitle] = useState('');
  const [skillIds, setSkillIds] = useState<string[]>([]);
  const [tagIds, setTagIds] = useState<string[]>([]);

  const [initial] = useState(() => {
    if (editing) return { day: dayOf(editing.startedAt), time: timeOf(editing.startedAt), seconds: editing.seconds };
    return suggestedStart(start.mode === 'new' ? start.day : undefined, todayKey);
  });
  const [day, setDay] = useState(initial.day);
  const [time, setTime] = useState(initial.time);
  const seconds = initial.seconds;
  const [hours, setHours] = useState(String(Math.floor(seconds / 3600)));
  const [minutes, setMinutes] = useState(String(Math.floor((seconds % 3600) / 60)));
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => node?.close();
  }, []);

  const toNumber = (value: string) => Math.max(0, Math.floor(Number(value) || 0));
  const startedAt = atTime(day, time);
  const endedAt = startedAt + (toNumber(hours) * 3600 + toNumber(minutes) * 60) * 1000;
  const check = checkManual(startedAt, endedAt, Date.now(), workspace.sessions, editing?.id);
  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

  const save = () => {
    if (check.error) return setError(check.error);
    const patch = { startedAt, endedAt, seconds: Math.round((endedAt - startedAt) / 1000) };
    if (editing) return onUpdate(editing.id, patch);
    const manualTarget: ManualTarget =
      target === 'card' ? { kind: 'card', cardId } : { kind: 'free', title, skillIds, labelIds: tagIds };
    if (target === 'card' && !cardId) return setError('Pick a card');
    if (target === 'free' && !title.trim()) return setError('Say what you worked on');
    const session = manualSession(workspace, manualTarget, startedAt, endedAt);
    if (!session) return setError('That card no longer exists');
    onAdd(session);
  };

  const skills = activeSkills(workspace.skills);

  return (
    <dialog
      ref={dialog}
      className="confirm goal-dialog log-dialog"
      aria-labelledby="log-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
    >
      <h2 id="log-title">{editing ? 'Edit time' : 'Log time'}</h2>
      <form
        className="goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        {editing ? (
          <p className="goal-help">
            <b>{editing.cardTitle}</b>
            {editing.free ? ' · no card' : ''}
          </p>
        ) : (
          <div className="goal-field">
            <span className="field-label">For</span>
            <div className="field-row" role="radiogroup" aria-label="Log time for">
              {(['card', 'free'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={target === value}
                  className={target === value ? 'chip chip--well is-on' : 'chip chip--well'}
                  disabled={value === 'card' && cards.length === 0}
                  onClick={() => setTarget(value)}
                >
                  {value === 'card' ? 'A card' : 'No card'}
                </button>
              ))}
            </div>
          </div>
        )}

        {!editing && target === 'card' && (
          <label className="goal-field">
            <span className="field-label">Card</span>
            <select className="goal-input" value={cardId} onChange={(event) => setCardId(event.target.value)}>
              {workspace.boards.map((board) => (
                <optgroup key={board.id} label={board.title}>
                  {cards
                    .filter((item) => item.board.id === board.id)
                    .map(({ card }) => (
                      <option key={card.id} value={card.id}>
                        {card.title}
                      </option>
                    ))}
                </optgroup>
              ))}
            </select>
          </label>
        )}

        {!editing && target === 'free' && (
          <>
            <label className="goal-field">
              <span className="field-label">What you did</span>
              <input
                className="goal-input"
                value={title}
                maxLength={MAX_FREE_TITLE}
                placeholder="Guitar practice"
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>
            {skills.length > 0 && (
              <div className="goal-field">
                <span className="field-label">Skills</span>
                <div className="field-row" aria-label="Skills">
                  {skills.map((skill) => {
                    const on = skillIds.includes(skill.id);
                    return (
                      <button
                        key={skill.id}
                        type="button"
                        aria-pressed={on}
                        className={on ? 'chip chip--well is-on' : 'chip chip--well'}
                        disabled={!on && skillIds.length >= MAX_SKILLS_PICKED}
                        onClick={() => setSkillIds(toggle(skillIds, skill.id))}
                      >
                        {skill.icon ? `${skill.icon} ` : ''}
                        {skill.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
            {workspace.labels.length > 0 && (
              <div className="goal-field">
                <span className="field-label">Tags</span>
                <div className="field-row" aria-label="Tags">
                  {workspace.labels.map((label) => {
                    const on = tagIds.includes(label.id);
                    return (
                      <button
                        key={label.id}
                        type="button"
                        aria-pressed={on}
                        className={on ? 'chip chip--well is-on' : 'chip chip--well'}
                        onClick={() => setTagIds(toggle(tagIds, label.id))}
                      >
                        <i style={{ background: dotColor(label.color) }} />
                        {label.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}

        <div className="goal-field">
          <span className="field-label">Day</span>
          <DatePicker value={day} onChange={setDay} max={todayKey} />
        </div>

        <div className="goal-form-row">
          <label className="goal-field">
            <span className="field-label">Started at</span>
            <input className="goal-input" type="time" value={time} onChange={(event) => setTime(event.target.value)} />
          </label>
          <div className="goal-field">
            <span className="field-label">For how long</span>
            <div className="confirm-time">
              <label>
                <input type="number" min={0} max={24} inputMode="numeric" value={hours} onChange={(event) => setHours(event.target.value)} />
                hours
              </label>
              <label>
                <input type="number" min={0} max={59} inputMode="numeric" value={minutes} onChange={(event) => setMinutes(event.target.value)} />
                minutes
              </label>
            </div>
          </div>
        </div>

        {!check.error && check.overlapSeconds > 0 && (
          <p className="goal-help" role="status">
            This overlaps {formatDuration(check.overlapSeconds)} you already tracked. That’s fine if you did both at once.
          </p>
        )}
        {error && (
          <p className="tags-error" role="alert">
            {error}
          </p>
        )}

        {editing && confirmingDelete ? (
          <div className="goal-confirm">
            <span className="tag-confirm-text">Delete this time?</span>
            <button type="button" className="btn btn--plain btn--small" onClick={() => setConfirmingDelete(false)}>
              Keep
            </button>
            <button type="button" className="btn btn--dark btn--small" onClick={() => onDelete(editing.id)}>
              Delete
            </button>
          </div>
        ) : (
          <div className="confirm-actions goal-actions">
            {editing && (
              <button type="button" className="delete-card" onClick={() => setConfirmingDelete(true)}>
                Delete
              </button>
            )}
            <button type="button" className="btn btn--soft" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--dark">
              {editing ? 'Save' : 'Log it'}
            </button>
          </div>
        )}
      </form>
    </dialog>
  );
}
