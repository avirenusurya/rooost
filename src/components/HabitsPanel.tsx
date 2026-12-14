import { useMemo, useState } from 'react';
import { dateFromKey } from '../board/dates';
import {
  activeHabits,
  dayValues,
  editableDays,
  isMet,
  MAX_HABITS,
  metDays,
  metThisWeek,
  STARTER_HABITS,
  valueText,
} from '../board/habits';
import type { CheckIn, Habit, Skill } from '../board/types';

type HabitsPanelProps = {
  habits: Habit[];
  checkIns: CheckIn[];
  skills: Skill[];
  now: number;
  onAddCheckIn: (habitId: string, day: string, value: number) => void;
  onRemoveCheckIns: (ids: string[]) => void;
  onNew: (starter?: (typeof STARTER_HABITS)[number]) => void;
  onEdit: (habit: Habit) => void;
  onRestore: (habit: Habit) => void;
};

const dayLabel = new Intl.DateTimeFormat(undefined, { weekday: 'short' });

/** One tap a day for the things that aren't tasks. A missed day is simply empty. */
export function HabitsPanel({
  habits,
  checkIns,
  skills,
  now,
  onAddCheckIn,
  onRemoveCheckIns,
  onNew,
  onEdit,
  onRestore,
}: HabitsPanelProps) {
  const today = new Date(now);
  const days = editableDays(today);
  const todayKey = days[days.length - 1];
  const [picked, setPicked] = useState<string | null>(null);
  const day = picked && days.includes(picked) ? picked : todayKey;

  const shown = activeHabits(habits);
  const archived = habits.filter((habit) => habit.archived);
  const values = useMemo(
    () => new Map(habits.map((habit) => [habit.id, dayValues(habit, checkIns)])),
    [habits, checkIns],
  );
  const skillOf = (habit: Habit) => skills.find((skill) => skill.id === habit.skillId);
  const unused = STARTER_HABITS.filter(
    (starter) => !habits.some((habit) => habit.name.toLowerCase() === starter.name.toLowerCase()),
  );

  if (shown.length === 0) {
    return (
      <section className="panel panel--habits" aria-label="Habits">
        <div className="panel-head">
          <h2>Habits</h2>
        </div>
        <p className="panel-empty">
          Track the things that aren’t tasks, one tap a day. A missed day is just empty, never a failure.
        </p>
        <div className="field-row habit-starters">
          {unused.map((starter) => (
            <button key={starter.name} type="button" className="chip chip--well" onClick={() => onNew(starter)}>
              {starter.icon} {starter.name}
            </button>
          ))}
          <button type="button" className="chip chip--well" onClick={() => onNew()}>
            + Your own
          </button>
        </div>
        {archived.length > 0 && <ArchivedHabits habits={archived} onRestore={onRestore} />}
      </section>
    );
  }

  return (
    <section className="panel panel--habits" aria-label="Habits">
      <div className="panel-head">
        <h2>Habits</h2>
        <button
          type="button"
          className="btn btn--plain btn--small"
          disabled={shown.length >= MAX_HABITS}
          title={shown.length >= MAX_HABITS ? `Up to ${MAX_HABITS} habits. Archive one to add another.` : undefined}
          onClick={() => onNew()}
        >
          Add habit
        </button>
      </div>

      <div className="habit-days" role="group" aria-label="Day to fill in">
        {days.map((key) => (
          <button
            key={key}
            type="button"
            className={key === day ? 'habit-day is-on' : 'habit-day'}
            aria-pressed={key === day}
            onClick={() => setPicked(key)}
          >
            <span>{key === todayKey ? 'Today' : dayLabel.format(dateFromKey(key))}</span>
            <b>{dateFromKey(key).getDate()}</b>
          </button>
        ))}
      </div>

      <ul className="habit-list">
        {shown.map((habit) => {
          const byDay = values.get(habit.id) ?? new Map<string, number>();
          const value = byDay.get(day);
          const met = metDays(habit, checkIns);
          const week = metThisWeek(met, today);
          const skill = skillOf(habit);
          const todays = checkIns.filter((item) => item.habitId === habit.id && item.day === day);
          return (
            <li key={habit.id} className={isMet(habit, value) ? 'habit is-met' : 'habit'}>
              <button type="button" className="habit-name" onClick={() => onEdit(habit)} aria-label={`Edit ${habit.name}`}>
                <span className="habit-icon" aria-hidden="true">
                  {habit.icon || '•'}
                </span>
                <span className="habit-title">{habit.name}</span>
                <span className="habit-sub">
                  {week} of {habit.perWeek} this week{skill ? ` · ${skill.icon ?? ''} ${skill.name}` : ''}
                </span>
              </button>

              <span className="habit-dots" aria-hidden="true">
                {days.map((key) => (
                  <i key={key} className={[met.has(key) ? 'is-met' : '', key === day ? 'is-day' : ''].join(' ')} />
                ))}
              </span>

              <span className="habit-control">
                {habit.kind === 'check' && (
                  <button
                    type="button"
                    className={isMet(habit, value) ? 'habit-check is-on' : 'habit-check'}
                    aria-pressed={isMet(habit, value)}
                    aria-label={`${habit.name}: ${isMet(habit, value) ? 'done' : 'not done'}`}
                    onClick={() =>
                      isMet(habit, value) ? onRemoveCheckIns(todays.map((item) => item.id)) : onAddCheckIn(habit.id, day, 1)
                    }
                  >
                    {isMet(habit, value) ? '✓' : ''}
                  </button>
                )}
                {habit.kind === 'count' && (
                  <>
                    <button
                      type="button"
                      className="habit-step"
                      aria-label={`One less ${habit.name}`}
                      disabled={!value}
                      onClick={() => onAddCheckIn(habit.id, day, -1)}
                    >
                      −
                    </button>
                    <span className="habit-value">{valueText(habit, value)}</span>
                    <button
                      type="button"
                      className="habit-step"
                      aria-label={`One more ${habit.name}`}
                      onClick={() => onAddCheckIn(habit.id, day, 1)}
                    >
                      +
                    </button>
                  </>
                )}
                {habit.kind === 'number' && (
                  <NumberEntry
                    key={`${habit.id}-${day}-${value ?? ''}`}
                    habit={habit}
                    value={value}
                    onSave={(next) => onAddCheckIn(habit.id, day, next)}
                    onClear={() => onRemoveCheckIns(todays.map((item) => item.id))}
                  />
                )}
              </span>
            </li>
          );
        })}
      </ul>
      {archived.length > 0 && <ArchivedHabits habits={archived} onRestore={onRestore} />}
    </section>
  );
}

function NumberEntry({
  habit,
  value,
  onSave,
  onClear,
}: {
  habit: Habit;
  value: number | undefined;
  onSave: (value: number) => void;
  onClear: () => void;
}) {
  const [text, setText] = useState(value === undefined ? '' : String(value));
  const commit = () => {
    if (text.trim() === '') {
      if (value !== undefined) onClear();
      return;
    }
    const next = Number(text);
    if (Number.isFinite(next) && next !== value && Math.abs(next) <= 1e6) onSave(next);
    else setText(value === undefined ? '' : String(value));
  };
  return (
    <label className="habit-number">
      <input
        type="number"
        step="any"
        inputMode="decimal"
        value={text}
        aria-label={habit.name}
        placeholder="—"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
        }}
      />
      {habit.unit && <span>{habit.unit}</span>}
    </label>
  );
}

function ArchivedHabits({ habits, onRestore }: { habits: Habit[]; onRestore: (habit: Habit) => void }) {
  return (
    <details className="habit-archived">
      <summary>Archived ({habits.length})</summary>
      <div className="field-row">
        {habits.map((habit) => (
          <button key={habit.id} type="button" className="chip chip--well" onClick={() => onRestore(habit)}>
            Restore {habit.icon} {habit.name}
          </button>
        ))}
      </div>
    </details>
  );
}
