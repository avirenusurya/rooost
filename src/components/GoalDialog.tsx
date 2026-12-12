import { useLayoutEffect, useRef, useState } from 'react';
import { dateKeyFromToday } from '../board/dates';
import {
  MAX_GOAL_TITLE,
  MAX_GOAL_UNIT,
  MAX_PER_CARD,
  METRIC_LABELS,
  newGoal,
  yearEnd,
  yearStart,
} from '../board/goals';
import { dotColor } from '../board/labels';
import { activeSkills } from '../board/skills';
import type { Goal, GoalMetric, Label, Skill } from '../board/types';
import { DatePicker } from './DatePicker';

type GoalDialogProps = {
  /** Missing when making a new goal. */
  goal: Goal | null;
  labels: Label[];
  skills: Skill[];
  gamify: boolean;
  onSave: (goal: Goal) => void;
  onArchive: (id: string, archived: boolean) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
};

const UNIT_HINT: Record<GoalMetric, string> = {
  tasks: 'Finished cards that count',
  hours: 'Hours tracked on cards that count',
  xp: 'XP earned in the chosen skills',
  manual: 'Numbers you log, plus finished cards that count',
};

export function GoalDialog({ goal, labels, skills, gamify, onSave, onArchive, onDelete, onClose }: GoalDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const year = goal?.year ?? new Date().getFullYear();
  const todayKey = dateKeyFromToday(0);
  const [title, setTitle] = useState(goal?.title ?? '');
  const [metric, setMetric] = useState<GoalMetric>(goal?.metric ?? 'tasks');
  const [target, setTarget] = useState(goal ? String(goal.target) : '');
  const [unit, setUnit] = useState(goal?.unit ?? '');
  const [perCard, setPerCard] = useState(String(goal?.perCard ?? 1));
  const [startDay, setStartDay] = useState(
    goal?.startDay ?? (todayKey.startsWith(`${year}-`) ? todayKey : yearStart(year)),
  );
  const [tagIds, setTagIds] = useState<string[]>(goal?.sources.tagIds ?? []);
  const [skillIds, setSkillIds] = useState<string[]>(goal?.sources.skillIds ?? []);
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) {
      node.showModal();
      node.querySelector<HTMLInputElement>('input')?.focus();
    }
    return () => node?.close();
  }, []);

  const metrics: GoalMetric[] = gamify || metric === 'xp' ? ['tasks', 'hours', 'xp', 'manual'] : ['tasks', 'hours', 'manual'];
  const pickableSkills = skills.filter((skill) => !skill.archived || skillIds.includes(skill.id));
  // Deleted tags stay in the goal (so past work keeps counting) but aren't shown.
  const knownTagIds = tagIds.filter((id) => labels.some((label) => label.id === id));
  const latestStart = todayKey < yearEnd(year) ? (todayKey < yearStart(year) ? yearStart(year) : todayKey) : yearEnd(year);
  const hiddenEntries = goal && goal.metric === 'manual' && metric !== 'manual' ? goal.entries.length : 0;

  const toggle = (list: string[], id: string) => (list.includes(id) ? list.filter((item) => item !== id) : [...list, id]);

  const save = () => {
    const name = title.trim();
    const amount = Number(target);
    const each = Number(perCard);
    if (!name) return setError('Give the goal a name');
    if (!Number.isFinite(amount) || amount <= 0) return setError('The target needs to be a number above 0');
    if (metric === 'manual' && (!Number.isFinite(each) || each <= 0 || each > MAX_PER_CARD)) {
      return setError(`Each card adds a number from above 0 to ${MAX_PER_CARD.toLocaleString()}`);
    }
    if (metric === 'xp' && skillIds.length === 0) return setError('Choose at least one skill for an XP goal');
    if (startDay < yearStart(year) || startDay > latestStart) {
      return setError('The start day has to be this year, and not after today');
    }
    const fields = {
      title: name,
      metric,
      target: amount,
      unit: metric === 'manual' && unit.trim() ? unit.trim() : undefined,
      perCard: metric === 'manual' ? each : undefined,
      startDay,
      sources: { tagIds, skillIds },
    };
    onSave(goal ? { ...goal, ...fields } : newGoal({ ...fields, year }));
  };

  return (
    <dialog
      ref={dialog}
      className="confirm goal-dialog"
      aria-labelledby="goal-title"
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
      <h2 id="goal-title">{goal ? 'Edit goal' : `A goal for ${year}`}</h2>
      <form
        className="goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          save();
        }}
      >
        <label className="goal-field">
          <span className="field-label">Goal</span>
          <input
            className="goal-input"
            value={title}
            maxLength={MAX_GOAL_TITLE}
            placeholder="Read 24 books"
            onChange={(event) => setTitle(event.target.value)}
          />
        </label>

        <div className="goal-field">
          <span className="field-label">Measured in</span>
          <div className="field-row" role="radiogroup" aria-label="Measured in">
            {metrics.map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={metric === value}
                className={metric === value ? 'chip chip--well is-on' : 'chip chip--well'}
                onClick={() => setMetric(value)}
              >
                {METRIC_LABELS[value]}
              </button>
            ))}
          </div>
          <span className="goal-help">{UNIT_HINT[metric]}</span>
          {hiddenEntries > 0 && (
            <span className="goal-help">
              Your {hiddenEntries} logged {hiddenEntries === 1 ? 'entry is' : 'entries are'} kept but hidden. Switch back to
              see {hiddenEntries === 1 ? 'it' : 'them'} again.
            </span>
          )}
        </div>

        <div className="goal-form-row">
          <label className="goal-field">
            <span className="field-label">Target{metric === 'hours' ? ' (hours)' : ''}</span>
            <input
              className="goal-input"
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={target}
              placeholder={metric === 'hours' ? '200' : '24'}
              onChange={(event) => setTarget(event.target.value)}
            />
          </label>
          {metric === 'manual' && (
            <label className="goal-field">
              <span className="field-label">Unit</span>
              <input
                className="goal-input"
                value={unit}
                maxLength={MAX_GOAL_UNIT}
                placeholder="books"
                onChange={(event) => setUnit(event.target.value)}
              />
            </label>
          )}
          {metric === 'manual' && (
            <label className="goal-field">
              <span className="field-label">Each card adds</span>
              <input
                className="goal-input"
                type="number"
                inputMode="decimal"
                min="0"
                step="any"
                value={perCard}
                onChange={(event) => setPerCard(event.target.value)}
              />
            </label>
          )}
        </div>

        <div className="goal-field">
          <span className="field-label">Counts from</span>
          <div className="field-row">
            <DatePicker value={startDay} min={yearStart(year)} max={latestStart} onChange={setStartDay} />
            {startDay !== yearStart(year) && (
              <button type="button" className="btn btn--plain btn--small" onClick={() => setStartDay(yearStart(year))}>
                From Jan 1
              </button>
            )}
          </div>
          <span className="goal-help">Work from this day to Dec 31 counts, and pace is measured over the same days.</span>
        </div>

        <div className="goal-field">
          <span className="field-label">What counts</span>
          <span className="goal-help">
            {metric === 'xp'
              ? 'XP from these skills.'
              : 'Cards you link to this goal always count. So do cards with these tags or in these skills.'}
          </span>
          {metric !== 'xp' && labels.length > 0 && (
            <div className="field-row" aria-label="Tags">
              {labels.map((label) => {
                const on = knownTagIds.includes(label.id);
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
          )}
          {pickableSkills.length > 0 && (
            <div className="field-row" aria-label="Skills">
              {pickableSkills.map((skill) => {
                const on = skillIds.includes(skill.id);
                return (
                  <button
                    key={skill.id}
                    type="button"
                    aria-pressed={on}
                    className={on ? 'chip chip--well is-on' : 'chip chip--well'}
                    onClick={() => setSkillIds(toggle(skillIds, skill.id))}
                  >
                    {skill.icon ? <span aria-hidden="true">{skill.icon}</span> : <i style={{ background: dotColor(skill.color) }} />}
                    {skill.name}
                  </button>
                );
              })}
            </div>
          )}
          {metric === 'xp' && activeSkills(skills).length === 0 && <span className="field-empty">Add a skill first</span>}
          {metric === 'manual' && (
            <span className="goal-help">
              Tip: count a thing with cards or with logged numbers, not both, or it counts twice.
            </span>
          )}
        </div>

        {error && (
          <p className="tags-error" role="alert">
            {error}
          </p>
        )}

        {goal && confirmingDelete ? (
          <div className="goal-confirm">
            <span className="tag-confirm-text">Delete “{goal.title}”? Cards linked to it will be unlinked.</span>
            <button type="button" className="btn btn--plain btn--small" onClick={() => setConfirmingDelete(false)}>
              Keep
            </button>
            <button type="button" className="btn btn--dark btn--small" onClick={() => onDelete(goal.id)}>
              Delete
            </button>
          </div>
        ) : (
          <div className="confirm-actions goal-actions">
            {goal && (
              <>
                <button type="button" className="delete-card" onClick={() => setConfirmingDelete(true)}>
                  Delete
                </button>
                <button type="button" className="btn btn--plain btn--small" onClick={() => onArchive(goal.id, !goal.archived)}>
                  {goal.archived ? 'Restore' : 'Archive'}
                </button>
              </>
            )}
            <button type="button" className="btn btn--soft" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn btn--dark">
              {goal ? 'Save' : 'Add goal'}
            </button>
          </div>
        )}
      </form>
    </dialog>
  );
}
