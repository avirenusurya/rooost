import { useLayoutEffect, useRef, useState } from 'react';
import { HABIT_KINDS, MAX_COUNT_TARGET, MAX_HABIT_NAME, MAX_HABIT_UNIT, STARTER_HABITS } from '../board/habits';
import { MAX_SKILL_ICON, activeSkills } from '../board/skills';
import { uid, type Habit, type HabitKind, type Skill } from '../board/types';

type HabitDialogProps = {
  /** An existing habit, or the starting fields for a new one. */
  habit: Habit | null;
  starter?: (typeof STARTER_HABITS)[number];
  habits: Habit[];
  skills: Skill[];
  onSave: (habit: Habit) => void;
  onArchive: (habit: Habit) => void;
  onDelete: (habit: Habit) => void;
  onClose: () => void;
};

export function HabitDialog({ habit, starter, habits, skills, onSave, onArchive, onDelete, onClose }: HabitDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const from = habit ?? starter;
  const [name, setName] = useState(from?.name ?? '');
  const [icon, setIcon] = useState(from?.icon ?? '');
  const [kind, setKind] = useState<HabitKind>(from?.kind ?? 'check');
  const [target, setTarget] = useState(String(from?.target ?? 8));
  const [unit, setUnit] = useState(from?.unit ?? '');
  const [perWeek, setPerWeek] = useState(from?.perWeek ?? 5);
  const [skillId, setSkillId] = useState(habit?.skillId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => node?.close();
  }, []);

  const pickable = skills.filter((skill) => !skill.archived || skill.id === skillId);

  const save = () => {
    const trimmed = name.trim();
    if (!trimmed) return setError('Give the habit a name');
    if (habits.some((other) => other.id !== habit?.id && other.name.trim().toLowerCase() === trimmed.toLowerCase())) {
      return setError('You already have a habit with that name');
    }
    const amount = Math.round(Number(target));
    if (kind === 'count' && (!Number.isFinite(amount) || amount < 1 || amount > MAX_COUNT_TARGET)) {
      return setError(`The daily target is a whole number from 1 to ${MAX_COUNT_TARGET}`);
    }
    const fields = {
      name: trimmed,
      icon: icon.trim() || undefined,
      kind,
      target: kind === 'count' ? amount : 1,
      unit: kind !== 'check' && unit.trim() ? unit.trim() : undefined,
      perWeek,
      skillId: skillId || undefined,
    };
    onSave(habit ? { ...habit, ...fields } : { id: uid(), createdAt: Date.now(), ...fields });
  };

  return (
    <dialog
      ref={dialog}
      className="confirm goal-dialog"
      aria-labelledby="habit-title"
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
      <h2 id="habit-title">{habit ? 'Edit habit' : 'New habit'}</h2>
      <form
        className="goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <div className="goal-form-row">
          <label className="goal-field habit-icon-field">
            <span className="field-label">Icon</span>
            <input className="goal-input" value={icon} maxLength={MAX_SKILL_ICON} placeholder="🧘" onChange={(event) => setIcon(event.target.value)} />
          </label>
          <label className="goal-field">
            <span className="field-label">Habit</span>
            <input
              className="goal-input"
              value={name}
              maxLength={MAX_HABIT_NAME}
              placeholder="Meditate"
              onChange={(event) => setName(event.target.value)}
            />
          </label>
        </div>

        <div className="goal-field">
          <span className="field-label">Kind</span>
          <div className="field-row" role="radiogroup" aria-label="Kind">
            {(Object.keys(HABIT_KINDS) as HabitKind[]).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={kind === value}
                className={kind === value ? 'chip chip--well is-on' : 'chip chip--well'}
                onClick={() => setKind(value)}
              >
                {HABIT_KINDS[value].label}
              </button>
            ))}
          </div>
          <span className="goal-help">{HABIT_KINDS[kind].hint}</span>
        </div>

        {kind !== 'check' && (
          <div className="goal-form-row">
            {kind === 'count' && (
              <label className="goal-field">
                <span className="field-label">A day is met at</span>
                <input
                  className="goal-input"
                  type="number"
                  min={1}
                  max={MAX_COUNT_TARGET}
                  inputMode="numeric"
                  value={target}
                  onChange={(event) => setTarget(event.target.value)}
                />
              </label>
            )}
            <label className="goal-field">
              <span className="field-label">Unit</span>
              <input
                className="goal-input"
                value={unit}
                maxLength={MAX_HABIT_UNIT}
                placeholder={kind === 'count' ? 'glasses' : 'hours'}
                onChange={(event) => setUnit(event.target.value)}
              />
            </label>
          </div>
        )}

        <label className="goal-field">
          <span className="field-label">Aim for {perWeek} {perWeek === 1 ? 'day' : 'days'} a week</span>
          <input type="range" min={1} max={7} value={perWeek} onChange={(event) => setPerWeek(Number(event.target.value))} />
        </label>

        {pickable.length > 0 && (
          <div className="goal-field">
            <span className="field-label">Grows a skill</span>
            <div className="field-row" role="radiogroup" aria-label="Skill">
              {[{ id: '', name: 'None', icon: '' } as Pick<Skill, 'id' | 'name' | 'icon'>, ...activeSkills(pickable)].map((skill) => (
                <button
                  key={skill.id || 'none'}
                  type="button"
                  role="radio"
                  aria-checked={skillId === skill.id}
                  className={skillId === skill.id ? 'chip chip--well is-on' : 'chip chip--well'}
                  onClick={() => setSkillId(skill.id)}
                >
                  {skill.icon ? `${skill.icon} ` : ''}
                  {skill.name}
                </button>
              ))}
            </div>
            <span className="goal-help">A met day adds a small 5 XP, so habits never outweigh real work.</span>
          </div>
        )}

        {error && (
          <p className="tags-error" role="alert">
            {error}
          </p>
        )}

        {habit && confirmingDelete ? (
          <div className="goal-confirm">
            <span className="tag-confirm-text">Delete “{habit.name}” and its history? Archive keeps the history.</span>
            <button type="button" className="btn btn--plain btn--small" onClick={() => setConfirmingDelete(false)}>
              Keep
            </button>
            <button type="button" className="btn btn--dark btn--small" onClick={() => onDelete(habit)}>
              Delete
            </button>
          </div>
        ) : (
          <div className="confirm-actions goal-actions">
            {habit && (
              <>
                <button type="button" className="delete-card" onClick={() => setConfirmingDelete(true)}>
                  Delete
                </button>
                <button type="button" className="btn btn--plain btn--small" onClick={() => onArchive(habit)}>
                  Archive
                </button>
              </>
            )}
            <button type="button" className="btn btn--soft" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--dark">
              {habit ? 'Save' : 'Add habit'}
            </button>
          </div>
        )}
      </form>
    </dialog>
  );
}
