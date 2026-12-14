import { useCallback, useEffect, useMemo, useState } from 'react';
import { dateKeyFromToday, formatClock, formatDue, formatDuration, isOverdue } from '../board/dates';
import { uid } from '../board/types';
import { WIDGET_NOTE_MAX, WIDGET_TITLE_MAX, withPending, type WidgetAction, type WidgetSummary } from '../board/widget';
import { fetchFeed, submitAction, WidgetsNotSetUp, type Feed } from '../board/widgetCloud';

const REFRESH_MS = 60_000;

/** Distributes WidgetAction over its members, so each kind keeps its own fields. */
type ActionFields = WidgetAction extends infer A ? (A extends WidgetAction ? Omit<A, 'id' | 'at'> : never) : never;

function readToken(): string | null {
  const match = /(?:^|[#&])t=([A-Za-z0-9_-]{32,200})/.exec(window.location.hash);
  return match ? match[1] : null;
}

/** A day-old summary still lists cards and habits, but nothing counts toward today yet. */
function forToday(summary: WidgetSummary, todayKey: string): WidgetSummary {
  if (summary.day === todayKey) return summary;
  return {
    ...summary,
    day: todayKey,
    todaySeconds: 0,
    habits: summary.habits.map((habit) => ({ ...habit, value: null, met: false })),
  };
}

type Load = { kind: 'loading' } | { kind: 'no-link' } | { kind: 'bad-link' } | { kind: 'not-set-up' } | { kind: 'offline' } | { kind: 'ready'; feed: Feed };

/** The page widgets show: in a Notion embed, the Windows widget board, or a phone. */
export function WidgetPage() {
  const [token] = useState(readToken);
  const [load, setLoad] = useState<Load>(token ? { kind: 'loading' } : { kind: 'no-link' });
  const [sent, setSent] = useState<WidgetAction[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [now, setNow] = useState(Date.now());

  const refresh = useCallback(async () => {
    if (!token) return;
    try {
      const feed = await fetchFeed(token);
      if (feed === 'bad-link') return setLoad({ kind: 'bad-link' });
      setLoad({ kind: 'ready', feed });
      // Requests the server now lists as pending no longer need keeping here.
      setSent((list) => list.filter((action) => !feed.pending.some((item) => item.id === action.id)));
    } catch (error) {
      setLoad((current) =>
        error instanceof WidgetsNotSetUp ? { kind: 'not-set-up' } : current.kind === 'ready' ? current : { kind: 'offline' },
      );
    }
  }, [token]);

  useEffect(() => {
    void refresh();
    const interval = setInterval(() => void refresh(), REFRESH_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    window.addEventListener('focus', refresh);
    return () => {
      clearInterval(interval);
      clearInterval(tick);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  // Follow the system's light or dark setting, as Notion and the OS widget boards do.
  useEffect(() => {
    const query = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.setAttribute('data-theme', query.matches ? 'dark' : 'light');
    apply();
    query.addEventListener('change', apply);
    return () => query.removeEventListener('change', apply);
  }, []);

  const todayKey = dateKeyFromToday(0);
  const feed = load.kind === 'ready' ? load.feed : null;
  const pending = useMemo(
    () => (feed ? [...feed.pending, ...sent.filter((action) => !feed.pending.some((item) => item.id === action.id))] : sent),
    [feed, sent],
  );
  const summary = feed?.summary ? withPending(forToday(feed.summary, todayKey), pending) : null;

  const send = async (fields: ActionFields) => {
    if (!token) return;
    const action = { ...fields, id: uid(), at: Date.now() } as WidgetAction;
    setSent((list) => [...list, action]);
    try {
      const result = await submitAction(token, action);
      if (result !== 'ok') {
        setSent((list) => list.filter((item) => item.id !== action.id));
        setMessage(
          result === 'read-only'
            ? 'This widget link can only show things. Allow changes for it in rooost.'
            : result === 'inbox-full'
              ? 'Too many changes are waiting. Open rooost once to apply them.'
              : 'That didn’t go through. Try again.',
        );
      } else {
        setMessage(null);
      }
    } catch {
      setSent((list) => list.filter((item) => item.id !== action.id));
      setMessage('You seem to be offline. Try again in a moment.');
    }
  };

  if (load.kind !== 'ready') {
    const text = {
      loading: 'Loading…',
      'no-link': 'This page needs a widget link. Make one in rooost under ··· → Widgets.',
      'bad-link': 'This widget link was revoked or isn’t valid. Make a new one in rooost under ··· → Widgets.',
      'not-set-up': 'Widgets aren’t set up on this rooost server yet. Its owner needs to run supabase/widget.sql.',
      offline: 'Can’t reach rooost right now. This will try again by itself.',
    }[load.kind];
    return (
      <main className="widget widget--empty">
        <p>{text}</p>
      </main>
    );
  }

  if (!summary) {
    return (
      <main className="widget widget--empty">
        <p>Open rooost once while signed in, and this widget will fill in.</p>
      </main>
    );
  }

  const canWrite = load.feed.canWrite;
  const running = summary.timer;
  const runningSeconds = running ? Math.max(0, Math.round((now - running.startedAt) / 1000)) : 0;
  const waiting = pending.length;

  return (
    <main className="widget">
      <header className="widget-head">
        <div>
          <h1>{formatDuration(summary.todaySeconds + (running && summary.day === todayKey ? runningSeconds : 0))} today</h1>
          <p>
            {summary.streak.weeks}-week streak · {Math.min(summary.streak.thisWeek, summary.streak.needed)} of{' '}
            {summary.streak.needed} days this week
          </p>
        </div>
        <a className="widget-open" href="/" target="_blank" rel="noreferrer">
          Open rooost
        </a>
      </header>

      {message && (
        <p className="widget-message" role="alert">
          {message}
        </p>
      )}

      <TimerBlock summary={summary} runningSeconds={runningSeconds} canWrite={canWrite} send={send} />

      {summary.habits.length > 0 && (
        <section className="widget-block" aria-label="Habits today">
          <h2>Habits today</h2>
          <ul className="widget-habits">
            {summary.habits.map((habit) => (
              <li key={habit.id} className={habit.met ? 'is-met' : ''}>
                <span className="widget-habit-name">
                  {habit.icon ? `${habit.icon} ` : ''}
                  {habit.name}
                </span>
                {habit.kind === 'check' && (
                  <button
                    type="button"
                    className={habit.met ? 'widget-tick is-on' : 'widget-tick'}
                    aria-pressed={habit.met}
                    aria-label={`${habit.name}: ${habit.met ? 'done' : 'not done'}`}
                    disabled={!canWrite}
                    onClick={() => void send({ type: 'checkIn', habitId: habit.id, day: summary.day, value: habit.met ? -(habit.value ?? 1) : 1 })}
                  >
                    {habit.met ? '✓' : ''}
                  </button>
                )}
                {habit.kind === 'count' && (
                  <span className="widget-count">
                    <span>
                      {habit.value ?? 0}/{habit.target}
                    </span>
                    <button
                      type="button"
                      className="widget-tick"
                      aria-label={`One more ${habit.name}`}
                      disabled={!canWrite}
                      onClick={() => void send({ type: 'checkIn', habitId: habit.id, day: summary.day, value: 1 })}
                    >
                      +
                    </button>
                  </span>
                )}
                {habit.kind === 'number' && (
                  <NumberHabit
                    key={`${habit.id}-${habit.value ?? ''}`}
                    value={habit.value}
                    unit={habit.unit}
                    label={habit.name}
                    disabled={!canWrite}
                    onSave={(value) => void send({ type: 'checkIn', habitId: habit.id, day: summary.day, value })}
                  />
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="widget-block" aria-label="Deadlines">
        <h2>Coming up</h2>
        {summary.deadlines.length === 0 ? (
          <p className="widget-quiet">No deadlines. Nice.</p>
        ) : (
          <ul className="widget-rows">
            {summary.deadlines.map((item) => (
              <DeadlineRow key={item.cardId} item={item} canWrite={canWrite} send={send} />
            ))}
          </ul>
        )}
      </section>

      {canWrite && <QuickAdd summary={summary} send={send} />}
      {canWrite && summary.cards.length > 0 && <AddNote summary={summary} send={send} />}

      {summary.goals.length > 0 && (
        <section className="widget-block" aria-label="Goals">
          <h2>Goals</h2>
          <ul className="widget-goals">
            {summary.goals.map((goal) => (
              <li key={goal.title}>
                <span className="widget-goal-text">
                  <span>{goal.title}</span>
                  <b>
                    {goal.value} / {goal.target}
                  </b>
                </span>
                <span className="widget-bar" role="progressbar" aria-valuenow={Math.round(goal.share * 100)} aria-valuemin={0} aria-valuemax={100} aria-label={goal.title}>
                  <i style={{ width: `${Math.round(goal.share * 100)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="widget-foot">
        {waiting > 0
          ? `${waiting} ${waiting === 1 ? 'change waits' : 'changes wait'} for rooost to open.`
          : load.feed.updatedAt
            ? `Updated ${new Date(load.feed.updatedAt).toLocaleString(undefined, { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })}`
            : ''}
        {!canWrite && ' · This link can only show things.'}
      </footer>
    </main>
  );
}

function TimerBlock({
  summary,
  runningSeconds,
  canWrite,
  send,
}: {
  summary: WidgetSummary;
  runningSeconds: number;
  canWrite: boolean;
  send: (fields: ActionFields) => Promise<void>;
}) {
  const [cardId, setCardId] = useState('');
  const running = summary.timer;
  if (running) {
    return (
      <section className="widget-block widget-timer is-running" aria-label="Timer">
        <span className="widget-timer-title">{running.title}</span>
        <span className="widget-clock">{formatClock(runningSeconds)}</span>
        {canWrite && (
          <button type="button" className="btn btn--dark btn--small" onClick={() => void send({ type: 'stopTimer' })}>
            Stop
          </button>
        )}
      </section>
    );
  }
  if (!canWrite || summary.cards.length === 0) return null;
  const picked = summary.cards.some((card) => card.id === cardId) ? cardId : summary.cards[0].id;
  return (
    <section className="widget-block widget-timer" aria-label="Timer">
      <select aria-label="Card to time" value={picked} onChange={(event) => setCardId(event.target.value)}>
        {summary.cards.map((card) => (
          <option key={card.id} value={card.id}>
            {card.title}
          </option>
        ))}
      </select>
      <button type="button" className="btn btn--dark btn--small" onClick={() => void send({ type: 'startTimer', cardId: picked })}>
        Start
      </button>
    </section>
  );
}

function DeadlineRow({
  item,
  canWrite,
  send,
}: {
  item: WidgetSummary['deadlines'][number];
  canWrite: boolean;
  send: (fields: ActionFields) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  return (
    <li className="widget-row">
      <span className="widget-row-main">
        <span className="widget-row-title">{item.title}</span>
        <span className="widget-row-sub">{item.board}</span>
      </span>
      {editing ? (
        <input
          type="date"
          aria-label={`Deadline for ${item.title}`}
          defaultValue={item.due}
          autoFocus
          onBlur={(event) => {
            setEditing(false);
            const due = event.target.value || null;
            if (due !== item.due) void send({ type: 'setDue', cardId: item.cardId, due });
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
            if (event.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <button
          type="button"
          className={isOverdue(item.due) ? 'widget-due is-late' : 'widget-due'}
          disabled={!canWrite}
          aria-label={`Due ${formatDue(item.due)}${canWrite ? ', change' : ''}`}
          onClick={() => setEditing(true)}
        >
          {formatDue(item.due)}
        </button>
      )}
      {canWrite && (
        <button type="button" className="widget-tick" aria-label={`Mark ${item.title} done`} onClick={() => void send({ type: 'markDone', cardId: item.cardId })}>
          ✓
        </button>
      )}
    </li>
  );
}

function QuickAdd({ summary, send }: { summary: WidgetSummary; send: (fields: ActionFields) => Promise<void> }) {
  const [title, setTitle] = useState('');
  const [due, setDue] = useState('');
  const [boardId, setBoardId] = useState(summary.boards[0]?.id ?? '');
  if (summary.boards.length === 0) return null;
  return (
    <form
      className="widget-block widget-form"
      aria-label="Add a task"
      onSubmit={(event) => {
        event.preventDefault();
        if (!title.trim()) return;
        void send({ type: 'addCard', boardId, title: title.trim(), due: due || null });
        setTitle('');
        setDue('');
      }}
    >
      <h2>Add a task</h2>
      <input value={title} maxLength={WIDGET_TITLE_MAX} placeholder="What needs doing?" aria-label="Task" onChange={(event) => setTitle(event.target.value)} />
      <div className="widget-form-row">
        <input type="date" value={due} aria-label="Deadline (optional)" onChange={(event) => setDue(event.target.value)} />
        {summary.boards.length > 1 && (
          <select value={boardId} aria-label="Board" onChange={(event) => setBoardId(event.target.value)}>
            {summary.boards.map((board) => (
              <option key={board.id} value={board.id}>
                {board.title}
              </option>
            ))}
          </select>
        )}
        <button type="submit" className="btn btn--dark btn--small" disabled={!title.trim()}>
          Add
        </button>
      </div>
    </form>
  );
}

function AddNote({ summary, send }: { summary: WidgetSummary; send: (fields: ActionFields) => Promise<void> }) {
  const [cardId, setCardId] = useState('');
  const [text, setText] = useState('');
  const picked = summary.cards.some((card) => card.id === cardId) ? cardId : summary.cards[0].id;
  return (
    <form
      className="widget-block widget-form"
      aria-label="Add a note"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        void send({ type: 'addNote', cardId: picked, text: text.trim() });
        setText('');
      }}
    >
      <h2>Add a note</h2>
      <select value={picked} aria-label="Card" onChange={(event) => setCardId(event.target.value)}>
        {summary.cards.map((card) => (
          <option key={card.id} value={card.id}>
            {card.title}
          </option>
        ))}
      </select>
      <textarea value={text} maxLength={WIDGET_NOTE_MAX} rows={2} placeholder="A thought, a link, a next step…" aria-label="Note" onChange={(event) => setText(event.target.value)} />
      <div className="widget-form-row">
        <button type="submit" className="btn btn--dark btn--small" disabled={!text.trim()}>
          Add note
        </button>
      </div>
    </form>
  );
}

function NumberHabit({
  value,
  unit,
  label,
  disabled,
  onSave,
}: {
  value: number | null;
  unit?: string;
  label: string;
  disabled: boolean;
  onSave: (value: number) => void;
}) {
  const [text, setText] = useState(value === null ? '' : String(value));
  return (
    <label className="widget-number">
      <input
        type="number"
        step="any"
        inputMode="decimal"
        value={text}
        disabled={disabled}
        aria-label={label}
        placeholder="—"
        onChange={(event) => setText(event.target.value)}
        onBlur={() => {
          const next = Number(text);
          if (text.trim() !== '' && Number.isFinite(next) && next !== value) onSave(next);
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
        }}
      />
      {unit && <span>{unit}</span>}
    </label>
  );
}
