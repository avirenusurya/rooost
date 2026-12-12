import { useLayoutEffect, useRef, useState } from 'react';
import { MAX_REST_DAYS, MAX_TOKENS, WEEKS_PER_TOKEN, type Consistency, type WeekStatus } from '../board/consistency';
import { dateFromKey, dateKeyFromToday, formatDue } from '../board/dates';
import type { RestSettings } from '../board/types';
import { DatePicker } from './DatePicker';

const WEEKS_SHOWN = 12;
const weekText = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });
const STATUS_TEXT: Record<WeekStatus, string> = {
  good: 'Kept',
  covered: 'Covered by a rest token',
  missed: 'Quiet week',
  rest: 'Rest week',
  current: 'This week, still going',
};

type ConsistencyPanelProps = {
  result: Consistency;
  rest: RestSettings;
  onEditRest: () => void;
};

/** Weekly consistency instead of a fragile daily streak. Quiet weeks are never called failures. */
export function ConsistencyPanel({ result, rest, onEditRest }: ConsistencyPanelProps) {
  const weeks = result.weeks.slice(-WEEKS_SHOWN);
  const current = result.weeks[result.weeks.length - 1];
  const thisWeek = current?.status === 'current' || current?.status === 'good' ? current : null;

  let line: string;
  if (result.weeks.length === 0) line = 'Track any time, finish a card or meet a habit to start your first week.';
  else if (result.freshStart) line = `Fresh start. Your best run was ${result.best} ${result.best === 1 ? 'week' : 'weeks'}.`;
  else if (thisWeek && thisWeek.status === 'current')
    line = `${thisWeek.active} of ${thisWeek.needed} active days this week. ${thisWeek.needed - thisWeek.active} to keep it going.`;
  else if (thisWeek) line = 'This week is already kept. Anything more is a bonus.';
  else line = 'A calm week. It doesn’t count against you.';

  return (
    <section className="panel panel--streak" aria-label="Consistency">
      <div className="panel-head">
        <h2>
          {result.streak} {result.streak === 1 ? 'week' : 'weeks'} in a row
        </h2>
        <button type="button" className="btn btn--plain btn--small" onClick={onEditRest}>
          Rest days
        </button>
      </div>
      <p className="streak-line">{line}</p>

      {weeks.length > 0 && (
        <ol className="streak-weeks" aria-label={`Last ${weeks.length} weeks`}>
          {weeks.map((week) => (
            <li
              key={week.monday}
              className={`streak-week streak-week--${week.status}`}
              title={`Week of ${weekText.format(dateFromKey(week.monday))}: ${STATUS_TEXT[week.status]} (${week.active} active ${week.active === 1 ? 'day' : 'days'})`}
            >
              <span className="visually-hidden">
                Week of {weekText.format(dateFromKey(week.monday))}: {STATUS_TEXT[week.status]}
              </span>
            </li>
          ))}
        </ol>
      )}

      <div className="streak-foot">
        <span className="streak-tokens" aria-label={`${result.tokens} of ${MAX_TOKENS} rest tokens`}>
          {Array.from({ length: MAX_TOKENS }, (_, index) => (
            <i key={index} className={index < result.tokens ? 'is-on' : ''} aria-hidden="true" />
          ))}
          Rest tokens
        </span>
        <span className="streak-help">
          A good week is {rest.weeklyTarget}+ active {rest.weeklyTarget === 1 ? 'day' : 'days'}. Every {WEEKS_PER_TOKEN}{' '}
          good weeks earn a token that covers a quiet one.
        </span>
      </div>
    </section>
  );
}

const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0];
const weekdayName = (day: number) =>
  new Intl.DateTimeFormat(undefined, { weekday: 'short' }).format(new Date(2024, 0, 7 + day));

export function RestDaysDialog({
  rest,
  onSave,
  onClose,
}: {
  rest: RestSettings;
  onSave: (rest: RestSettings) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [target, setTarget] = useState(rest.weeklyTarget);
  const [weekdays, setWeekdays] = useState(rest.weekdays);
  const [days, setDays] = useState(rest.days);
  const [adding, setAdding] = useState<string | null>(null);

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => node?.close();
  }, []);

  const upcoming = [...days].sort().reverse();
  const workingDays = 7 - weekdays.length;

  return (
    <dialog
      ref={dialog}
      className="confirm goal-dialog"
      aria-labelledby="rest-title"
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
      <h2 id="rest-title">Rest days</h2>
      <form
        className="goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          onSave({ weeklyTarget: target, weekdays, days });
        }}
      >
        <label className="goal-field">
          <span className="field-label">
            A good week has {target} active {target === 1 ? 'day' : 'days'}
          </span>
          <input type="range" min={1} max={7} value={target} onChange={(event) => setTarget(Number(event.target.value))} />
          {target > workingDays && (
            <span className="goal-help">
              With {weekdays.length} rest {weekdays.length === 1 ? 'day' : 'days'} a week, {workingDays} active days is enough.
            </span>
          )}
        </label>

        <div className="goal-field">
          <span className="field-label">Days off every week</span>
          <div className="field-row" aria-label="Days off every week">
            {WEEKDAYS.map((day) => {
              const on = weekdays.includes(day);
              return (
                <button
                  key={day}
                  type="button"
                  aria-pressed={on}
                  className={on ? 'chip chip--well is-on' : 'chip chip--well'}
                  disabled={!on && weekdays.length >= 6}
                  onClick={() => setWeekdays(on ? weekdays.filter((item) => item !== day) : [...weekdays, day])}
                >
                  {weekdayName(day)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="goal-field">
          <span className="field-label">Single days off (holidays, sick days)</span>
          <div className="field-row">
            <DatePicker value={adding} onChange={setAdding} />
            <button
              type="button"
              className="btn btn--plain btn--small"
              disabled={!adding || days.includes(adding) || days.length >= MAX_REST_DAYS}
              onClick={() => {
                if (adding) setDays([...days, adding]);
                setAdding(null);
              }}
            >
              Add
            </button>
          </div>
          {upcoming.length > 0 && (
            <div className="field-row" aria-label="Days off">
              {upcoming.slice(0, 30).map((day) => (
                <button
                  key={day}
                  type="button"
                  className="chip chip--well is-on"
                  aria-label={`Remove ${formatDue(day)}`}
                  onClick={() => setDays(days.filter((item) => item !== day))}
                >
                  {day === dateKeyFromToday(0) ? 'Today' : formatDue(day)} ×
                </button>
              ))}
            </div>
          )}
          <span className="goal-help">Rest days never count against you. Work on them still counts.</span>
        </div>

        <div className="confirm-actions goal-actions">
          <button type="button" className="btn btn--soft" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="btn btn--dark">
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
