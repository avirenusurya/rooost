import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { activeSkills } from '../board/skills';
import {
  contribution,
  formatCode,
  MAX_CIRCLE_MEMBERS,
  MAX_MESSAGE,
  MAX_SHARED_GOAL_TITLE,
  metricUnit,
  rankWeek,
  readCode,
  weekOf,
  type SharedMetric,
} from '../board/social';
import {
  addGoal,
  deleteGoal,
  deleteMessage,
  inviteByCode,
  leaveCircle,
  loadMessages,
  loadNotes,
  loadStats,
  renameCircle,
  sendMessage,
  setPinned,
  watchMessages,
  type Circle,
  type MemberStats,
  type Message,
  type MyProfile,
  type Person,
  type SharedGoal,
} from '../board/socialCloud';
import type { Workspace } from '../board/types';
import type { WorkEvent } from '../board/xp';

type Tab = 'chat' | 'notes' | 'week' | 'goals' | 'people';
const TABS: { id: Tab; label: string }[] = [
  { id: 'chat', label: 'Chat' },
  { id: 'notes', label: 'Notes' },
  { id: 'week', label: 'This week' },
  { id: 'goals', label: 'Goals' },
  { id: 'people', label: 'People' },
];

type CircleDialogProps = {
  circle: Circle;
  me: MyProfile;
  goals: SharedGoal[];
  workspace: Workspace;
  events: WorkEvent[];
  onSetLink: (goalId: string, skillIds: string[]) => void;
  onShareStats: (share: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
  onClose: () => void;
  notify: (message: string) => void;
};

const time = new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
const FORMER: Person = { userId: '', name: 'Former member', emoji: '👋' };
const MEDALS = ['🥇', '🥈', '🥉'];

export function CircleDialog(props: CircleDialogProps) {
  const { circle, onClose } = props;
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<Tab>('chat');

  useLayoutEffect(() => {
    const node = dialog.current;
    if (node && !node.open) node.showModal();
    return () => node?.close();
  }, []);

  const people = useMemo(() => new Map(circle.members.map((member) => [member.userId, member as Person])), [circle.members]);

  return (
    <dialog
      ref={dialog}
      className="confirm circle-dialog"
      aria-labelledby="circle-title"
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
      <div className="circle-head">
        <h2 id="circle-title">{circle.name}</h2>
        <button type="button" className="icon-btn" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <div className="seg circle-tabs" role="tablist" aria-label="Circle">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            aria-pressed={tab === item.id}
            className={tab === item.id ? 'is-on' : ''}
            onClick={() => setTab(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <div className="circle-body" role="tabpanel">
        {(tab === 'chat' || tab === 'notes') && <ChatTab {...props} people={people} notesOnly={tab === 'notes'} />}
        {tab === 'week' && <WeekTab {...props} />}
        {tab === 'goals' && <GoalsTab {...props} people={people} />}
        {tab === 'people' && <PeopleTab {...props} />}
      </div>
    </dialog>
  );
}

function useAction(notify: (message: string) => void) {
  const [busy, setBusy] = useState(false);
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Something went wrong. Try again.');
    } finally {
      setBusy(false);
    }
  };
  return { busy, run };
}

/** A small "are you sure" bar inside the dialog, instead of the browser's confirm box. */
function useAsk() {
  const [asking, setAsking] = useState<{ text: string; yes: string; action: () => void } | null>(null);
  const ask = (text: string, yes: string, action: () => void) => setAsking({ text, yes, action });
  const bar = asking && (
    <div className="ask-bar" role="alert">
      <span>{asking.text}</span>
      <button type="button" className="btn btn--plain btn--small" onClick={() => setAsking(null)}>
        Cancel
      </button>
      <button
        type="button"
        className="btn btn--dark btn--small"
        onClick={() => {
          setAsking(null);
          asking.action();
        }}
      >
        {asking.yes}
      </button>
    </div>
  );
  return { ask, bar };
}

function ChatTab({
  circle,
  me,
  people,
  notesOnly,
  notify,
}: CircleDialogProps & { people: Map<string, Person>; notesOnly: boolean }) {
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [draft, setDraft] = useState('');
  const { busy, run } = useAction(notify);
  const list = useRef<HTMLOListElement>(null);

  useEffect(() => {
    let stop: (() => void) | null = null;
    let gone = false;
    setMessages(null);
    (notesOnly ? loadNotes(circle.id) : loadMessages(circle.id))
      .then((loaded) => !gone && setMessages(loaded))
      .catch(() => !gone && setMessages([]));
    void watchMessages(circle.id, (change) => {
      setMessages((current) => {
        if (!current) return current;
        if (change.type === 'delete') return current.filter((item) => item.id !== change.id);
        const next = current.filter((item) => item.id !== change.message.id);
        if (notesOnly && !change.message.pinned) return next;
        const merged = [...next, change.message].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        return notesOnly ? merged.reverse() : merged;
      });
    }).then((unsubscribe) => (gone ? unsubscribe() : (stop = unsubscribe)));
    return () => {
      gone = true;
      stop?.();
    };
  }, [circle.id, notesOnly]);

  // Stay at the newest message as the chat grows.
  useEffect(() => {
    if (!notesOnly && list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, notesOnly]);

  const send = () => {
    const body = draft.trim();
    if (!body || busy) return;
    void run(async () => {
      const sent = await sendMessage(circle.id, body);
      setDraft('');
      setMessages((current) => (current && !current.some((item) => item.id === sent.id) ? [...current, sent] : current));
    });
  };

  const update = (id: string, patch: Partial<Message> | null) =>
    setMessages((current) =>
      current &&
      (patch === null
        ? current.filter((item) => item.id !== id)
        : current
            .map((item) => (item.id === id ? { ...item, ...patch } : item))
            .filter((item) => !notesOnly || item.pinned)),
    );

  let lastDay = '';
  return (
    <div className={notesOnly ? 'chat chat--notes' : 'chat'}>
      {messages === null ? (
        <p className="panel-empty">Loading…</p>
      ) : messages.length === 0 ? (
        <p className="panel-empty">
          {notesOnly
            ? 'No notes yet. Pin a message in Chat and it’s kept here: plans, links, the reading list.'
            : 'Say hi. Messages here are seen by everyone in the circle.'}
        </p>
      ) : (
        <ol ref={list} className="chat-list" aria-label={notesOnly ? 'Pinned notes' : 'Messages'}>
          {messages.map((item) => {
            const author = people.get(item.userId) ?? FORMER;
            const when = new Date(item.createdAt);
            const dayLabel = day.format(when);
            const showDay = !notesOnly && dayLabel !== lastDay;
            lastDay = dayLabel;
            const mine = item.userId === me.userId;
            return (
              <li key={item.id} className={item.pinned && !notesOnly ? 'chat-item is-pinned' : 'chat-item'}>
                {showDay && <div className="chat-day">{dayLabel}</div>}
                <div className="chat-meta">
                  <span aria-hidden="true">{author.emoji}</span>
                  <b>{mine ? 'You' : author.name}</b>
                  <time dateTime={item.createdAt}>{notesOnly ? `${dayLabel}, ${time.format(when)}` : time.format(when)}</time>
                  <span className="chat-actions">
                    <button
                      type="button"
                      className="btn btn--plain btn--small"
                      aria-pressed={item.pinned}
                      onClick={() =>
                        void run(async () => {
                          await setPinned(item.id, !item.pinned);
                          update(item.id, { pinned: !item.pinned });
                        })
                      }
                    >
                      {item.pinned ? 'Unpin' : 'Pin as note'}
                    </button>
                    {mine && (
                      <button
                        type="button"
                        className="btn btn--plain btn--small"
                        onClick={() =>
                          void run(async () => {
                            await deleteMessage(item.id);
                            update(item.id, null);
                          })
                        }
                      >
                        Delete
                      </button>
                    )}
                  </span>
                </div>
                <p className="chat-body">{item.body}</p>
              </li>
            );
          })}
        </ol>
      )}
      {!notesOnly && (
        <form
          className="chat-compose"
          onSubmit={(event) => {
            event.preventDefault();
            send();
          }}
        >
          <textarea
            className="goal-input"
            rows={2}
            value={draft}
            maxLength={MAX_MESSAGE}
            placeholder="Message the circle. Enter sends, Shift+Enter for a new line."
            aria-label="Message"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                event.preventDefault();
                send();
              }
            }}
          />
          <button type="submit" className="btn btn--dark btn--small" disabled={busy || !draft.trim()}>
            Send
          </button>
        </form>
      )}
    </div>
  );
}

function WeekTab({ circle, me, onShareStats, notify }: CircleDialogProps) {
  const [stats, setStats] = useState<MemberStats[] | null>(null);
  const { busy, run } = useAction(notify);
  const week = weekOf(Date.now());

  useEffect(() => {
    let gone = false;
    loadStats(circle.members.map((member) => member.userId))
      .then((loaded) => !gone && setStats(loaded))
      .catch(() => !gone && setStats([]));
    return () => {
      gone = true;
    };
  }, [circle.members, me.shareStats]);

  if (!stats) return <p className="panel-empty">Loading…</p>;
  const sharing = new Set(stats.map((item) => item.userId));
  // Your own row follows your switch at once, before your first numbers arrive.
  if (me.shareStats) sharing.add(me.userId);
  else sharing.delete(me.userId);
  const rows = rankWeek(
    circle.members
      .filter((member) => sharing.has(member.userId))
      .map((member) => ({ ...member, stats: stats.find((item) => item.userId === member.userId) ?? null })),
    week,
  );
  const quiet = circle.members.filter((member) => !sharing.has(member.userId));

  return (
    <div className="week-board">
      <p className="goal-help">
        Ranked by days you showed up this week, then XP. Starts fresh every Monday, so anyone can lead.
      </p>
      {!me.shareStats && (
        <div className="circles-empty">
          <p>You’re not sharing your week, so you aren’t on the board.</p>
          <button type="button" className="btn btn--dark btn--small" disabled={busy} onClick={() => void run(() => onShareStats(true))}>
            Share my week
          </button>
        </div>
      )}
      {rows.length > 0 ? (
        <ol className="week-list">
          {rows.map((row) => {
            const current = row.stats && row.stats.week === week ? row.stats : null;
            return (
              <li key={row.userId} className={row.leader ? 'week-row is-leader' : 'week-row'}>
                <span className="week-place" aria-label={row.place ? `Place ${row.place}` : undefined}>
                  {row.place ? MEDALS[row.place - 1] : ''}
                </span>
                <span className="week-who">
                  {row.emoji} {row.userId === me.userId ? 'You' : row.name}
                </span>
                {current ? (
                  <>
                    <span className="week-days">
                      {current.activeDays}/7 <small>days</small>
                    </span>
                    <span>
                      {current.xp} <small>XP</small>
                    </span>
                    <span>
                      {current.hours} <small>h</small>
                    </span>
                    <span>
                      {current.streak} <small>wk streak</small>
                    </span>
                  </>
                ) : (
                  <span className="week-none">Nothing yet this week</span>
                )}
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="panel-empty">Nobody is sharing their week yet.</p>
      )}
      {quiet.length > 0 && (
        <p className="goal-help">
          Not sharing: {quiet.map((member) => (member.userId === me.userId ? 'you' : member.name)).join(', ')}.
        </p>
      )}
    </div>
  );
}

function GoalsTab({
  circle,
  me,
  goals,
  workspace,
  events,
  people,
  onSetLink,
  onRefresh,
  notify,
}: CircleDialogProps & { people: Map<string, Person> }) {
  const year = new Date().getFullYear();
  const [title, setTitle] = useState('');
  const [metric, setMetric] = useState<SharedMetric>('hours');
  const [target, setTarget] = useState(100);
  const [linking, setLinking] = useState<string | null>(null);
  const { busy, run } = useAction(notify);
  const skills = activeSkills(workspace.skills);
  const { ask, bar } = useAsk();
  const mine = goals.filter((goal) => goal.circleId === circle.id);

  return (
    <div className="shared-goals">
      {bar}
      {mine.length === 0 && <p className="panel-empty">No shared goals yet. Set one everyone works toward together.</p>}
      {mine.map((goal) => {
        const total = goal.progress.reduce((sum, item) => sum + item.value, 0);
        const share = Math.min(1, total / goal.target);
        const linked = workspace.circleLinks.find((link) => link.goalId === goal.id)?.skillIds ?? [];
        const myValue = contribution(goal, events, workspace.circleLinks);
        const canDelete = goal.createdBy === me.userId || circle.ownerId === me.userId;
        return (
          <article key={goal.id} className="shared-goal">
            <div className="shared-goal-head">
              <b>{goal.title}</b>
              <span>
                {Math.round(total * 10) / 10} / {goal.target} {metricUnit(goal.metric, goal.target)}
                {goal.year !== year ? ` · ${goal.year}` : ''}
              </span>
            </div>
            <div className="goal-bar" role="progressbar" aria-valuemin={0} aria-valuemax={goal.target} aria-valuenow={total} aria-label={goal.title}>
              <i style={{ width: `${share * 100}%` }} />
            </div>
            <ul className="shared-goal-people">
              {[...goal.progress]
                .sort((a, b) => b.value - a.value)
                .filter((item) => item.value > 0)
                .map((item) => {
                  const who = item.userId === me.userId ? null : people.get(item.userId) ?? FORMER;
                  return (
                    <li key={item.userId}>
                      {who ? `${who.emoji} ${who.name}` : 'You'}: {item.value}
                    </li>
                  );
                })}
            </ul>
            <div className="shared-goal-foot">
              <span className="goal-help">
                You add {myValue} {metricUnit(goal.metric, myValue)} from{' '}
                {linked.length === 0
                  ? 'all your work'
                  : skills.filter((skill) => linked.includes(skill.id)).map((skill) => skill.name).join(', ') || 'archived skills'}
                .
              </span>
              <button type="button" className="btn btn--plain btn--small" onClick={() => setLinking(linking === goal.id ? null : goal.id)}>
                {linking === goal.id ? 'Done' : 'Choose what counts'}
              </button>
              {canDelete && (
                <button
                  type="button"
                  className="btn btn--plain btn--small"
                  disabled={busy}
                  onClick={() =>
                    ask(`Remove “${goal.title}” for everyone in the circle?`, 'Remove', () =>
                      void run(async () => {
                        await deleteGoal(goal.id);
                        onSetLink(goal.id, []);
                        await onRefresh();
                      }),
                    )
                  }
                >
                  Remove
                </button>
              )}
            </div>
            {linking === goal.id && (
              <div className="field-row year-areas" aria-label="Skills that count">
                {skills.length === 0 && <span className="goal-help">Add skills to choose; until then all your work counts.</span>}
                {skills.map((skill) => {
                  const on = linked.includes(skill.id);
                  return (
                    <button
                      key={skill.id}
                      type="button"
                      aria-pressed={on}
                      className={on ? 'chip chip--well is-on' : 'chip chip--well'}
                      onClick={() => onSetLink(goal.id, on ? linked.filter((id) => id !== skill.id) : [...linked, skill.id])}
                    >
                      {skill.icon} {skill.name}
                    </button>
                  );
                })}
              </div>
            )}
          </article>
        );
      })}
      <form
        className="shared-goal-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (!title.trim()) return;
          void run(async () => {
            await addGoal({ circleId: circle.id, title, metric, target, year });
            setTitle('');
            await onRefresh();
          });
        }}
      >
        <span className="field-label">New shared goal for {year}</span>
        <div className="field-row">
          <input
            className="goal-input"
            value={title}
            maxLength={MAX_SHARED_GOAL_TITLE}
            placeholder="1,000 hours of study together"
            aria-label="Goal title"
            onChange={(event) => setTitle(event.target.value)}
          />
          <input
            className="goal-input year-target"
            type="number"
            min={1}
            max={1000000}
            value={target}
            aria-label="Target"
            onChange={(event) => setTarget(Math.max(1, Math.min(1000000, Math.round(Number(event.target.value) || 1))))}
          />
          <select className="goal-input" value={metric} aria-label="Counts" onChange={(event) => setMetric(event.target.value as SharedMetric)}>
            <option value="hours">hours</option>
            <option value="tasks">tasks done</option>
            <option value="xp">XP</option>
          </select>
          <button type="submit" className="btn btn--dark btn--small" disabled={busy || !title.trim()}>
            Add
          </button>
        </div>
        <p className="goal-help">Everyone’s app adds its own number. Only the numbers are shared.</p>
      </form>
    </div>
  );
}

const INVITE_TEXT = {
  sent: 'If that code exists, they’ll see your invite.',
  full: `This circle is full (${MAX_CIRCLE_MEMBERS} people, invites included).`,
  'slow-down': 'That’s a lot of invites. Try again in an hour.',
  'not-member': 'You’re no longer in this circle.',
} as const;

function PeopleTab({ circle, me, onRefresh, onClose, notify }: CircleDialogProps) {
  const [code, setCode] = useState('');
  const [name, setName] = useState(circle.name);
  const { busy, run } = useAction(notify);
  const owner = circle.ownerId === me.userId;
  const valid = readCode(code);
  const { ask, bar } = useAsk();

  return (
    <div className="people">
      {bar}
      <ul className="people-list">
        {circle.members.map((member) => (
          <li key={member.userId}>
            <span>
              {member.emoji} {member.userId === me.userId ? `${member.name || 'You'} (you)` : member.name}
              {member.userId === circle.ownerId && <span className="people-owner">owner</span>}
            </span>
            {owner && member.userId !== me.userId && (
              <button
                type="button"
                className="btn btn--plain btn--small"
                disabled={busy}
                onClick={() =>
                  ask(`Remove ${member.name}? They lose the chat straight away.`, 'Remove', () =>
                    void run(async () => {
                      await leaveCircle(circle.id, member.userId);
                      await onRefresh();
                    }),
                  )
                }
              >
                Remove
              </button>
            )}
          </li>
        ))}
      </ul>
      {circle.pendingInvites > 0 && (
        <p className="goal-help">
          {circle.pendingInvites} {circle.pendingInvites === 1 ? 'invite is' : 'invites are'} waiting for an answer.
        </p>
      )}

      <form
        className="field-row"
        onSubmit={(event) => {
          event.preventDefault();
          if (!valid) return;
          void run(async () => {
            notify(INVITE_TEXT[await inviteByCode(circle.id, valid)]);
            setCode('');
            await onRefresh();
          });
        }}
      >
        <input
          className="goal-input"
          value={code}
          maxLength={12}
          placeholder="Friend code, e.g. YE6W-QJKJ"
          aria-label="Friend code to invite"
          onChange={(event) => setCode(event.target.value)}
        />
        <button type="submit" className="btn btn--dark btn--small" disabled={busy || !valid || valid === me.code}>
          Invite
        </button>
      </form>
      <p className="goal-help">
        Your own code is {formatCode(me.code)}. People join only after they accept.
      </p>

      {owner && (
        <form
          className="field-row"
          onSubmit={(event) => {
            event.preventDefault();
            if (!name.trim() || name.trim() === circle.name) return;
            void run(async () => {
              await renameCircle(circle.id, name);
              await onRefresh();
            });
          }}
        >
          <input className="goal-input" value={name} maxLength={60} aria-label="Circle name" onChange={(event) => setName(event.target.value)} />
          <button type="submit" className="btn btn--plain btn--small" disabled={busy || !name.trim() || name.trim() === circle.name}>
            Rename
          </button>
        </form>
      )}

      <button
        type="button"
        className="btn btn--plain btn--small people-leave"
        disabled={busy}
        onClick={() =>
          ask(
            circle.members.length === 1
              ? `You’re the last one here. Leaving deletes ${circle.name} and its chat.`
              : `Leave ${circle.name}?`,
            'Leave',
            () =>
              void run(async () => {
                await leaveCircle(circle.id);
                onClose();
                await onRefresh();
              }),
          )
        }
      >
        Leave circle
      </button>
    </div>
  );
}
