import { useState } from 'react';
import { formatDuration } from '../board/dates';
import type { Timer } from '../board/types';
import { ConfirmDialog } from './ConfirmDialog';

type StaleTimerDialogProps = {
  timer: Timer;
  onKeepGoing: () => void;
  onSave: (seconds: number) => void;
  /** Set when rooost wasn't running from this time on (asleep or closed), so the time until then is offered. */
  awayFrom?: number;
};

const clock = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });

export function StaleTimerDialog({ timer, onKeepGoing, onSave, awayFrom }: StaleTimerDialogProps) {
  const [elapsed] = useState(() => Math.round((Date.now() - timer.startedAt) / 1000));
  const [suggested] = useState(() => (awayFrom ? Math.round((awayFrom - timer.startedAt) / 1000) : elapsed));
  const [hours, setHours] = useState(() => String(Math.floor(suggested / 3600)));
  const [minutes, setMinutes] = useState(() => String(Math.floor((suggested % 3600) / 60)));

  const toNumber = (value: string) => Math.max(0, Math.floor(Number(value) || 0));

  return (
    <ConfirmDialog
      title={awayFrom ? 'Welcome back' : 'Still working?'}
      cancelLabel={awayFrom ? 'Keep all of it' : 'Still working'}
      confirmLabel="Stop and save"
      onCancel={onKeepGoing}
      onConfirm={() => onSave(toNumber(hours) * 3600 + toNumber(minutes) * 60)}
    >
      {awayFrom ? (
        <p className="confirm-text">
          “{timer.cardTitle}” kept running while rooost was closed or your computer slept, from{' '}
          {clock.format(awayFrom)} until now ({formatDuration(Math.round((Date.now() - awayFrom) / 1000))}). Save only
          the time until you left, or keep all {formatDuration(elapsed)} if you were working.
        </p>
      ) : (
        <p className="confirm-text">
          “{timer.cardTitle}” has been running for {formatDuration(elapsed)}. If you forgot it, set the
          time you actually worked.
        </p>
      )}
      <div className="confirm-time">
        <label>
          <input
            type="number"
            min={0}
            inputMode="numeric"
            value={hours}
            onChange={(event) => setHours(event.target.value)}
          />
          hours
        </label>
        <label>
          <input
            type="number"
            min={0}
            max={59}
            inputMode="numeric"
            value={minutes}
            onChange={(event) => setMinutes(event.target.value)}
          />
          minutes
        </label>
      </div>
    </ConfirmDialog>
  );
}
