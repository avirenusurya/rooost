import { useLayoutEffect, useRef, useState } from 'react';
import { dateFromKey, dateKeyFromToday } from '../board/dates';
import {
  formatGoalValue,
  formatTarget,
  paceText,
  projectionText,
  yearEnd,
  type GoalProgress,
} from '../board/goals';
import { uid, type Goal, type GoalEntry } from '../board/types';
import { ChartFrame, Lines, Table, type Series } from './charts';
import { DatePicker } from './DatePicker';
import { CloseIcon } from './Icons';

type GoalDetailProps = {
  goal: Goal;
  progress: GoalProgress;
  onEdit: () => void;
  onOpenCard: (id: string) => void;
  /** Present only for cards that still exist. */
  cardExists: (id: string) => boolean;
  onAddEntry: (entry: GoalEntry) => void;
  onDeleteEntry: (id: string) => void;
  onClose: () => void;
};

const shortDay = new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' });

export function GoalDetail({ goal, progress, onEdit, onOpenCard, cardExists, onAddEntry, onDeleteEntry, onClose }: GoalDetailProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const todayKey = dateKeyFromToday(0);
  const lastDay = todayKey < yearEnd(goal.year) ? todayKey : yearEnd(goal.year);
  const [day, setDay] = useState(lastDay >= goal.startDay ? lastDay : goal.startDay);
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [error, setError] = useState('');

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) {
      node.showModal();
      node.focus();
    }
    return () => node?.close();
  }, []);

  const share = Math.min(1, progress.value / goal.target);
  const pendingShare = Math.min(1 - share, progress.pending / goal.target);
  const projection = projectionText(goal, progress);
  const series: Series = { id: 'progress', name: 'Progress', color: 'green' };
  const values = progress.series.map((point) => point.value);
  const pace = progress.series.map((_, index) => (goal.target * (index + 1)) / progress.windowDays);
  const format = (value: number) => formatGoalValue(goal, value);
  const entries = [...goal.entries].sort((a, b) => b.day.localeCompare(a.day));

  const addEntry = () => {
    const value = Number(amount);
    if (!amount.trim() || !Number.isFinite(value) || value === 0) return setError('Enter a number, like 5 or -1 to correct');
    setError('');
    onAddEntry({ id: uid(), day, amount: value, ...(note.trim() ? { note: note.trim() } : {}) });
    setAmount('');
    setNote('');
  };

  return (
    <dialog
      ref={dialog}
      className="sheet goal-detail"
      tabIndex={-1}
      aria-labelledby="goal-detail-title"
      onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          onClose();
        }
      }}
      onClose={() => {
        if (!dialog.current?.open) onClose();
      }}
      onClick={(event) => {
        if (event.target === dialog.current) onClose();
      }}
    >
      <div className="sheet-body">
        <div className="sheet-top">
          <span className="goal-detail-year">
            {goal.year}
            {goal.archived ? ' · archived' : ''}
          </span>
          <div className="goal-detail-actions">
            <button type="button" className="btn btn--soft btn--small" onClick={onEdit}>
              Edit
            </button>
            <button type="button" className="icon-btn icon-btn--soft" aria-label="Close" onClick={onClose}>
              <CloseIcon />
            </button>
          </div>
        </div>

        <h2 id="goal-detail-title" className="goal-detail-title">
          {goal.title}
        </h2>
        <p className="goal-detail-figure">
          <b>{format(progress.value)}</b> of {formatTarget(goal)}
        </p>
        <div
          className="goal-bar goal-bar--big"
          role="progressbar"
          aria-label={goal.title}
          aria-valuemin={0}
          aria-valuemax={goal.target}
          aria-valuenow={Math.min(goal.target, progress.value)}
          aria-valuetext={`${format(progress.value)} of ${formatTarget(goal)}`}
        >
          <i style={{ width: `${share * 100}%` }} />
          {pendingShare > 0 && <i className="goal-bar-pending" style={{ width: `${pendingShare * 100}%` }} />}
          <b style={{ left: `${Math.min(1, progress.expected / goal.target) * 100}%` }} aria-hidden="true" />
        </div>
        <p className="goal-detail-pace">
          {paceText(goal, progress, todayKey)}
          {projection && ` · ${projection}`}
        </p>
        {progress.nothingCounts && (
          <p className="goal-help">Nothing counts toward this yet. Edit it to choose tags or skills, or link cards to it.</p>
        )}

        {progress.series.length > 1 && (
          <ChartFrame
            title="Progress and pace"
            summary={`Running total since ${shortDay.format(dateFromKey(goal.startDay))}, with the pace that reaches the target by Dec 31.`}
            table={
              <Table
                head={['Day', 'Progress', 'Pace']}
                rows={progress.series
                  .filter((_, index) => index % 7 === 0 || index === progress.series.length - 1)
                  .map((point) => {
                    const index = progress.series.indexOf(point);
                    return [shortDay.format(dateFromKey(point.day)), format(point.value), format(pace[index])];
                  })}
              />
            }
          >
            <Lines
              points={progress.series.map((point) => shortDay.format(dateFromKey(point.day)))}
              lines={[{ series, values }]}
              focus={null}
              format={format}
              pointLabel={(index) => shortDay.format(dateFromKey(progress.series[index].day))}
              reference={{ name: 'Pace', values: pace }}
              height={190}
            />
          </ChartFrame>
        )}

        {goal.metric === 'manual' && (
          <div className="field">
            <span className="field-label">Log progress</span>
            <form
              className="goal-entry-form"
              onSubmit={(event) => {
                event.preventDefault();
                addEntry();
              }}
            >
              <DatePicker value={day} min={goal.startDay} max={yearEnd(goal.year)} onChange={setDay} />
              <input
                className="goal-input goal-input--amount"
                type="number"
                inputMode="decimal"
                step="any"
                value={amount}
                placeholder={`+1${goal.unit ? ` ${goal.unit}` : ''}`}
                aria-label="Amount"
                onChange={(event) => setAmount(event.target.value)}
              />
              <input
                className="goal-input"
                value={note}
                maxLength={200}
                placeholder="Note (optional)"
                aria-label="Note"
                onChange={(event) => setNote(event.target.value)}
              />
              <button type="submit" className="btn btn--dark btn--small">
                Add
              </button>
            </form>
            {error && (
              <p className="tags-error" role="alert">
                {error}
              </p>
            )}
            {entries.length > 0 && (
              <ul className="rows goal-rows">
                {entries.map((entry) => (
                  <li key={entry.id} className="row row--static">
                    <div className="row-main">
                      <span className="row-title">
                        {entry.amount > 0 ? '+' : ''}
                        {formatGoalValue(goal, entry.amount)}
                      </span>
                      <span className="row-sub">
                        {shortDay.format(dateFromKey(entry.day))}
                        {entry.note ? ` · ${entry.note}` : ''}
                        {entry.day < goal.startDay ? ' · before the start day, not counted' : ''}
                      </span>
                    </div>
                    <button type="button" className="icon-btn" aria-label="Delete entry" onClick={() => onDeleteEntry(entry.id)}>
                      <CloseIcon size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="field">
          <span className="field-label">
            What counted
            {progress.contributors.length > 0 && <span className="field-count">{progress.contributors.length} cards</span>}
          </span>
          {progress.contributors.length === 0 ? (
            <p className="field-empty">Nothing yet.</p>
          ) : (
            <ul className="rows goal-rows">
              {progress.contributors.slice(0, 50).map((item) => (
                <li key={item.cardId} className="row row--static">
                  {cardExists(item.cardId) ? (
                    <button type="button" className="row-main" onClick={() => onOpenCard(item.cardId)}>
                      <span className="row-title">{item.title}</span>
                    </button>
                  ) : (
                    <div className="row-main">
                      <span className="row-title">{item.title}</span>
                      <span className="row-sub">Deleted card</span>
                    </div>
                  )}
                  <span className="row-due">{format(item.amount)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </dialog>
  );
}
