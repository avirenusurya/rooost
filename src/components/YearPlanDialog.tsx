import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { MAX_SKILL_NAME } from '../board/skills';
import type { Workspace } from '../board/types';
import { customArea, goalTitle, LIFE_AREAS, planYear, type AreaChoice, type LifeArea, type YearPlan } from '../board/yearPlan';

type YearPlanDialogProps = {
  workspace: Workspace;
  year: number;
  onCreate: (plan: YearPlan) => void;
  onClose: () => void;
};

const STATUS_TEXT = { new: 'New', have: 'Already have', limit: 'Can’t add: limit reached' } as const;

/** Picks life areas and turns them into skills, goals and habits in one undoable step. */
export function YearPlanDialog({ workspace, year, onCreate, onClose }: YearPlanDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [custom, setCustom] = useState<LifeArea[]>([]);
  const [customName, setCustomName] = useState('');
  const [picked, setPicked] = useState<Record<string, AreaChoice>>({});
  const [word, setWord] = useState(workspace.profile.word);
  const [intention, setIntention] = useState(workspace.profile.intention);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => node?.close();
  }, []);

  const areas = [...LIFE_AREAS, ...custom];
  const choices = areas.map((area) => picked[area.id]).filter(Boolean);
  const plan = useMemo(
    () => planYear(workspace, choices, year, { word: word.trim(), intention: intention.trim() }),
    [workspace, choices, year, word, intention],
  );
  const making = plan.skills.length + plan.goals.length + plan.habits.length;

  const toggleArea = (area: LifeArea) =>
    setPicked((current) => {
      const next = { ...current };
      if (next[area.id]) delete next[area.id];
      else next[area.id] = { area, goal: true, goalTarget: area.goal.target, habits: area.habits.map((habit) => habit.name) };
      return next;
    });
  const update = (id: string, patch: Partial<AreaChoice>) =>
    setPicked((current) => ({ ...current, [id]: { ...current[id], ...patch } }));

  return (
    <dialog
      ref={dialog}
      className="confirm goal-dialog year-dialog"
      aria-labelledby="year-title"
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
      <h2 id="year-title">Plan {year}</h2>
      <form
        className="goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          onCreate(plan);
        }}
      >
        <div className="goal-field">
          <span className="field-label">Which parts of life matter this year?</span>
          <div className="field-row year-areas" aria-label="Life areas">
            {areas.map((area) => {
              const on = Boolean(picked[area.id]);
              return (
                <button
                  key={area.id}
                  type="button"
                  aria-pressed={on}
                  className={on ? 'chip chip--well is-on' : 'chip chip--well'}
                  onClick={() => toggleArea(area)}
                >
                  {area.icon} {area.name}
                </button>
              );
            })}
          </div>
          <div className="field-row">
            <input
              className="goal-input"
              value={customName}
              maxLength={MAX_SKILL_NAME}
              placeholder="Your own, e.g. Biochem"
              aria-label="Add your own area"
              onChange={(event) => setCustomName(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault();
                  (event.currentTarget.nextElementSibling as HTMLButtonElement | null)?.click();
                }
              }}
            />
            <button
              type="button"
              className="btn btn--plain btn--small"
              disabled={!customName.trim() || areas.some((area) => area.name.toLowerCase() === customName.trim().toLowerCase())}
              onClick={() => {
                const area = customArea(customName, custom.length);
                setCustom([...custom, area]);
                toggleArea(area);
                setCustomName('');
              }}
            >
              Add
            </button>
          </div>
        </div>

        {choices.map(({ area, goal, goalTarget, habits }) => (
          <fieldset key={area.id} className="year-area">
            <legend>
              {area.icon} {area.name}
            </legend>
            <label className="year-line">
              <input type="checkbox" checked={goal} onChange={(event) => update(area.id, { goal: event.target.checked })} />
              <span>Goal: {goalTitle(area, goalTarget)}</span>
              <input
                type="number"
                className="goal-input year-target"
                min={1}
                value={goalTarget}
                disabled={!goal}
                aria-label={`Target for ${area.name}`}
                onChange={(event) => update(area.id, { goalTarget: Math.max(1, Math.round(Number(event.target.value) || 1)) })}
              />
            </label>
            {area.habits.map((habit) => (
              <label key={habit.name} className="year-line">
                <input
                  type="checkbox"
                  checked={habits.includes(habit.name)}
                  onChange={(event) =>
                    update(area.id, {
                      habits: event.target.checked ? [...habits, habit.name] : habits.filter((name) => name !== habit.name),
                    })
                  }
                />
                <span>
                  Habit: {habit.icon} {habit.name}, {habit.perWeek}× a week
                </span>
              </label>
            ))}
          </fieldset>
        ))}

        <div className="goal-form-row">
          <label className="goal-field">
            <span className="field-label">Word of the year</span>
            <input className="goal-input" value={word} maxLength={30} placeholder="Steady" onChange={(event) => setWord(event.target.value)} />
          </label>
        </div>
        <label className="goal-field">
          <span className="field-label">By December, I want to…</span>
          <input
            className="goal-input"
            value={intention}
            maxLength={300}
            placeholder="show up for the small things every week"
            onChange={(event) => setIntention(event.target.value)}
          />
        </label>

        {plan.rows.length > 0 && (
          <ul className="year-summary" aria-label="What will be made">
            {plan.rows.map((row, index) => (
              <li key={index} className={`year-row year-row--${row.status}`}>
                <span>
                  {row.kind === 'skill' ? 'Skill' : row.kind === 'goal' ? 'Goal' : 'Habit'}: {row.name}
                </span>
                <span>{STATUS_TEXT[row.status]}</span>
              </li>
            ))}
          </ul>
        )}

        <div className="confirm-actions goal-actions">
          <button type="button" className="btn btn--soft" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--dark" disabled={making === 0 && !word.trim() && !intention.trim()}>
            Create my year{making > 0 ? ` (${making})` : ''}
          </button>
        </div>
      </form>
    </dialog>
  );
}
