import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  dateFromKey,
  daysUntil,
  formatCountdown,
  formatDue,
  formatDuration,
  isOverdue,
  toDateKey,
} from '../board/dates';
import {
  addSessionsByDay,
  finishedCards,
  mondayOf,
  secondsByDay,
  secondsByLabel,
  sessionsOnDay,
  sumBetween,
  RUNNING_SESSION_ID,
  withRunningTimer,
} from '../board/stats';
import { dotColor } from '../board/labels';
import { useNow, useTimerApi } from '../board/timerContext';
import { activeDaysOf, consistency } from '../board/consistency';
import { STARTER_HABITS } from '../board/habits';
import { FREE_BOARD_ID } from '../board/manual';
import { journalDays } from '../board/profile';
import { activePins, isCardDone, type Card, type Habit, type Session, type Workspace } from '../board/types';
import { pendingXp, xpByWeek, type XpModel } from '../board/xp';
import { ConsistencyPanel } from './ConsistencyPanel';
import { GoalsPanel } from './GoalsPanel';
import { HabitsPanel } from './HabitsPanel';
import { ProgressPanel } from './ProgressPanel';
import { SkillsPanel } from './SkillsPanel';
import { ChevronRightIcon, CloseIcon, PinIcon, PlayIcon, StopIcon } from './Icons';
import { Heatmap } from './Heatmap';
import { Timeline } from './Timeline';
import { Calendar } from './Calendar';

const PLAN_VIEW_KEY = 'rooost.planView';
type PlanView = 'timeline' | 'calendar';

function readPlanView(): PlanView {
  try {
    return localStorage.getItem(PLAN_VIEW_KEY) === 'calendar' ? 'calendar' : 'timeline';
  } catch {
    return 'timeline';
  }
}

const fullDay = new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric' });

type YouPageProps = {
  workspace: Workspace;
  /** False while the page is slid out of view; its clock pauses then. */
  active: boolean;
  onOpenCard: (id: string) => void;
  onTogglePin: (id: string) => void;
  onDeleteSession: (id: string) => void;
  xp: XpModel;
  gamify: boolean;
  onOpenSkills: () => void;
  onNewGoal: () => void;
  onOpenGoal: (id: string) => void;
  onCarryOver: (fromYear: number) => void;
  onLogTime: (day: string) => void;
  onEditSession: (session: Session) => void;
  onAddCheckIn: (habitId: string, day: string, value: number) => void;
  onRemoveCheckIns: (ids: string[]) => void;
  onNewHabit: (starter?: (typeof STARTER_HABITS)[number]) => void;
  onEditHabit: (habit: Habit) => void;
  onRestoreHabit: (habit: Habit) => void;
  onEditRest: () => void;
};

/** Past three the pills get smaller, and any that don't fit slide along one row. */
function PinRow({ cards, onOpenCard }: { cards: Card[]; onOpenCard: (id: string) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  const measure = useCallback(() => {
    const node = row.current;
    if (!node) return;
    const left = node.scrollLeft > 1;
    const right = node.scrollLeft + node.clientWidth < node.scrollWidth - 1;
    setMore((current) => (current.left === left && current.right === right ? current : { left, right }));
  }, []);

  useLayoutEffect(() => {
    measure();
    const node = row.current;
    if (!node) return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [measure, cards.length]);

  const slide = (direction: number) =>
    row.current?.scrollBy({ left: direction * row.current.clientWidth * 0.8, behavior: 'smooth' });

  return (
    <div className={cards.length > 3 ? 'pins-wrap pins-wrap--many' : 'pins-wrap'}>
      {more.left && (
        <button
          type="button"
          className="icon-btn icon-btn--soft pins-arrow pins-arrow--back"
          aria-label="Earlier pinned deadlines"
          onClick={() => slide(-1)}
        >
          <ChevronRightIcon size={14} />
        </button>
      )}
      <div className="pins" ref={row} onScroll={measure}>
        {cards.map((card) => (
          <button key={card.id} type="button" className="pin-pill" onClick={() => onOpenCard(card.id)}>
            <span className="pin-pill-title">{card.title}</span>
            <span className="pin-pill-count">{formatCountdown(card.due!)}</span>
          </button>
        ))}
      </div>
      {more.right && (
        <button
          type="button"
          className="icon-btn icon-btn--soft pins-arrow"
          aria-label="Later pinned deadlines"
          onClick={() => slide(1)}
        >
          <ChevronRightIcon size={14} />
        </button>
      )}
    </div>
  );
}

export function YouPage({
  workspace,
  active,
  onOpenCard,
  onTogglePin,
  onDeleteSession,
  xp,
  gamify,
  onOpenSkills,
  onNewGoal,
  onOpenGoal,
  onCarryOver,
  onLogTime,
  onEditSession,
  onAddCheckIn,
  onRemoveCheckIns,
  onNewHabit,
  onEditHabit,
  onRestoreHabit,
  onEditRest,
}: YouPageProps) {
  const { tracked, runningCardId, start, stop, discard } = useTimerApi();
  const now = useNow(active ? (workspace.timer ? 15000 : 60000) : null);
  const [boardFilter, setBoardFilter] = useState('all');
  const [selectedDay, setSelectedDay] = useState(() => toDateKey(new Date()));
  const [planView, setPlanViewState] = useState<PlanView>(readPlanView);
  const setPlanView = (next: PlanView) => {
    setPlanViewState(next);
    try {
      localStorage.setItem(PLAN_VIEW_KEY, next);
    } catch {
      // Remembering the choice is a nicety; it still works without storage.
    }
  };

  // History is counted once per change; the running timer is added on top each tick.
  const running = useMemo(() => withRunningTimer([], workspace.timer, now), [workspace.timer, now]);
  const pastOverall = useMemo(() => secondsByDay(workspace.sessions), [workspace.sessions]);
  const overall = useMemo(() => addSessionsByDay(pastOverall, running), [pastOverall, running]);

  // A board that was deleted or filtered away shouldn't leave a stale filter behind.
  const filter = workspace.boards.some((board) => board.id === boardFilter) ? boardFilter : 'all';
  const pastFiltered = useMemo(
    () => (filter === 'all' ? workspace.sessions : workspace.sessions.filter((session) => session.boardId === filter)),
    [workspace.sessions, filter],
  );
  const runningFiltered = useMemo(
    () => (filter === 'all' ? running : running.filter((session) => session.boardId === filter)),
    [running, filter],
  );
  const filtered = useMemo(() => [...pastFiltered, ...runningFiltered], [pastFiltered, runningFiltered]);
  const pastHeat = useMemo(
    () => (filter === 'all' ? pastOverall : secondsByDay(pastFiltered)),
    [filter, pastOverall, pastFiltered],
  );
  const heat = useMemo(() => addSessionsByDay(pastHeat, runningFiltered), [pastHeat, runningFiltered]);

  const pastAllTime = useMemo(() => pastFiltered.reduce((sum, session) => sum + session.seconds, 0), [pastFiltered]);
  const allTimeSeconds = runningFiltered.reduce((sum, session) => sum + session.seconds, pastAllTime);

  const labelsByCard = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const board of workspace.boards) {
      for (const card of Object.values(board.cards)) map.set(card.id, card.labelIds);
    }
    return map;
  }, [workspace.boards]);
  const pastTagTotals = useMemo(
    () =>
      secondsByLabel(pastFiltered, (session) => labelsByCard.get(session.cardId) ?? session.labelIds ?? []),
    [pastFiltered, labelsByCard],
  );
  const tagTotals = useMemo(() => {
    const totals = new Map(pastTagTotals);
    for (const session of runningFiltered) {
      for (const id of labelsByCard.get(session.cardId) ?? []) totals.set(id, (totals.get(id) ?? 0) + session.seconds);
    }
    return workspace.labels
      .map((label) => ({ label, seconds: totals.get(label.id) ?? 0 }))
      .filter((item) => item.seconds > 0)
      .sort((a, b) => b.seconds - a.seconds);
  }, [pastTagTotals, runningFiltered, labelsByCard, workspace.labels]);

  const today = new Date(now);
  const todaySeconds = overall.get(toDateKey(today)) ?? 0;
  const pastActive = useMemo(
    () => new Set([...activeDaysOf(xp.events), ...journalDays(workspace.journal)]),
    [xp.events, workspace.journal],
  );
  const runningToday = todaySeconds > 0 && !pastActive.has(toDateKey(today));
  const weekly = useMemo(() => {
    const days = runningToday ? new Set([...pastActive, toDateKey(new Date(now))]) : pastActive;
    return consistency(days, workspace.rest, new Date(now));
    // Recounted when the day or the data changes, not on every clock tick.
  }, [pastActive, runningToday, workspace.rest, toDateKey(today)]);
  const weekSeconds = sumBetween(overall, mondayOf(today), today);
  const yearStart = new Date(today.getFullYear() - 1, today.getMonth(), today.getDate() + 1);
  const yearSeconds = sumBetween(overall, yearStart, today);

  const finished = useMemo(
    () => finishedCards(workspace.boards, workspace.sessions),
    [workspace.boards, workspace.sessions],
  );

  const pins = activePins(workspace).sort((a, b) => a.card.due!.localeCompare(b.card.due!));

  // Clicking a skill tile or legend entry brings that skill forward in every chart.
  const [focus, setFocus] = useState<string | null>(null);
  const focused = focus && workspace.skills.some((skill) => skill.id === focus) ? focus : null;
  const todayKey = toDateKey(new Date(now));
  const weekXp = useMemo(() => xpByWeek(xp.events, 1, new Date(now))[0].bySkill, [xp.events, todayKey]);
  const pending = useMemo(() => {
    const result = pendingXp(workspace, now);
    return { ...result, seconds: running[0]?.seconds ?? 0 };
  }, [workspace, now, running]);

  const deadlines = workspace.boards
    .flatMap((board) =>
      Object.values(board.cards)
        .filter((card) => card.due !== null && !isCardDone(board, card.id))
        .map((card) => ({ board, card })),
    )
    .sort((a, b) => a.card.due!.localeCompare(b.card.due!));

  const dayEntries = sessionsOnDay(filtered, selectedDay);
  const dueOnDay = workspace.boards.flatMap((board) =>
    Object.values(board.cards)
      .filter((card) => card.due === selectedDay)
      .map((card) => ({ board, card, done: isCardDone(board, card.id) })),
  );
  // What was finished that day. Cards that were also due that day are already listed above.
  const finishedOnDay = finished.filter(({ card, day }) => day === selectedDay && card.due !== selectedDay);
  const dayTotal = dayEntries.reduce((sum, entry) => sum + entry.seconds, 0);

  const freeSubtitle = (session: Session) => {
    const names = (session.skillIds ?? [])
      .map((id) => workspace.skills.find((skill) => skill.id === id)?.name)
      .filter(Boolean);
    return names.length > 0 ? `No card · ${names.join(', ')}` : 'No card';
  };

  const boardNameOf = (boardId: string, fallback: string) =>
    workspace.boards.find((board) => board.id === boardId)?.title ?? fallback;

  return (
    <div className="you">
      <header className="head">
        <div className="head-title">
          <h1 className="you-title">{formatDuration(todaySeconds)} today</h1>
          <p className="head-sub">
            {weekly.streak}-week streak. {formatDuration(weekSeconds)} this week. {formatDuration(yearSeconds)} this
            year.
          </p>
        </div>
        {pins.length > 0 && <PinRow cards={pins.map(({ card }) => card)} onOpenCard={onOpenCard} />}
      </header>

      <div className="you-body">
        <ConsistencyPanel result={weekly} rest={workspace.rest} onEditRest={onEditRest} />

        <HabitsPanel
          habits={workspace.habits}
          checkIns={workspace.checkIns}
          skills={workspace.skills}
          now={now}
          onAddCheckIn={onAddCheckIn}
          onRemoveCheckIns={onRemoveCheckIns}
          onNew={onNewHabit}
          onEdit={onEditHabit}
          onRestore={onRestoreHabit}
        />

        <GoalsPanel
          workspace={workspace}
          events={xp.events}
          now={now}
          gamify={gamify}
          onNew={onNewGoal}
          onOpen={onOpenGoal}
          onCarryOver={onCarryOver}
        />

        <SkillsPanel
          skills={workspace.skills}
          xp={xp}
          pending={pending}
          weekXp={weekXp}
          gamify={gamify}
          focus={focused}
          onFocus={setFocus}
          onOpenSkills={onOpenSkills}
        />

        <section
          className="panel panel--heat"
          aria-label="Activity"
          data-accent={workspace.boards.find((board) => board.id === filter)?.color}
        >
          <div className="panel-head">
            <h2>Last 12 months</h2>
            {workspace.boards.length > 1 && (
              <div className="panel-filters" role="group" aria-label="Filter by board">
                {[{ id: 'all', title: 'All boards' }, ...workspace.boards].map((board) => (
                  <button
                    key={board.id}
                    type="button"
                    className={filter === board.id ? 'chip chip--well is-on' : 'chip chip--well'}
                    aria-pressed={filter === board.id}
                    onClick={() => setBoardFilter(board.id)}
                  >
                    {board.title}
                  </button>
                ))}
              </div>
            )}
          </div>
          <Heatmap totals={heat} selected={selectedDay} onSelect={setSelectedDay} todayKey={toDateKey(new Date(now))} />
          <div className="heat-foot">
            {allTimeSeconds > 0 && (
              <div className="heat-totals">
                <span>
                  <b>{formatDuration(allTimeSeconds)}</b> all time
                </span>
                {tagTotals.map(({ label, seconds }) => (
                  <span key={label.id} className="heat-tag">
                    <i style={{ background: dotColor(label.color) }} />
                    {label.name} <b>{formatDuration(seconds)}</b>
                  </span>
                ))}
              </div>
            )}
            <div className="heat-legend" aria-hidden="true">
              <span>Under 1h</span>
              <i className="hm hm--1" />
              <i className="hm hm--2" />
              <i className="hm hm--3" />
              <i className="hm hm--4" />
              <span>4h or more</span>
            </div>
          </div>
        </section>

        <ProgressPanel
          skills={workspace.skills}
          events={xp.events}
          undatedXp={xp.undatedXp}
          pending={pending}
          gamify={gamify}
          focus={focused}
          onFocus={setFocus}
          now={now}
        />

        <section className="panel panel--plan" aria-label="Plan">
          <div className="panel-head">
            <h2>Plan</h2>
            <div className="view-slider view-slider--small" data-view={planView} role="group" aria-label="Plan view">
              <span className="view-thumb" aria-hidden="true" />
              <button type="button" aria-pressed={planView === 'timeline'} onClick={() => setPlanView('timeline')}>
                Timeline
              </button>
              <button type="button" aria-pressed={planView === 'calendar'} onClick={() => setPlanView('calendar')}>
                Calendar
              </button>
            </div>
          </div>
          {planView === 'timeline' ? (
            <Timeline boards={workspace.boards} sessions={workspace.sessions} onOpenCard={onOpenCard} />
          ) : (
            <Calendar
              boards={workspace.boards}
              totals={heat}
              finished={finished}
              selected={selectedDay}
              onSelect={setSelectedDay}
              onOpenCard={onOpenCard}
            />
          )}
        </section>

        <div className="you-lower">
          <section className="panel panel--coming" aria-label="Coming up">
            <div className="panel-head">
              <h2>Coming up</h2>
              {deadlines.length > 0 && <span className="panel-count">{deadlines.length}</span>}
            </div>
            {deadlines.length === 0 ? (
              <p className="panel-empty">No deadlines yet. Give a card a date and it shows up here.</p>
            ) : (
              <ul className="rows">
                {deadlines.map(({ board, card }) => {
                  const late = isOverdue(card.due!);
                  const soon = !late && daysUntil(card.due!) <= 1;
                  const running = runningCardId === card.id;
                  const seconds = tracked.get(card.id) ?? 0;
                  return (
                    <li key={card.id} className="row">
                      <button
                        type="button"
                        className={card.pinned ? 'row-pin is-on' : 'row-pin'}
                        aria-pressed={card.pinned}
                        aria-label={card.pinned ? `Unpin ${card.title}` : `Pin ${card.title}`}
                        title={card.pinned ? 'Unpin countdown' : 'Pin countdown'}
                        onClick={() => onTogglePin(card.id)}
                      >
                        <PinIcon size={15} />
                      </button>
                      <button type="button" className="row-main" onClick={() => onOpenCard(card.id)}>
                        <span className="row-title">{card.title}</span>
                        <span className="row-sub">
                          {board.title}
                          {seconds > 0 && ` · ${formatDuration(seconds)}`}
                        </span>
                      </button>
                      <span
                        className={['row-due', late ? 'is-late' : '', soon ? 'is-soon' : ''].join(' ')}
                      >
                        {formatDue(card.due!)}
                      </span>
                      <button
                        type="button"
                        className={running ? 'row-play is-running' : 'row-play'}
                        aria-label={running ? `Stop timer on ${card.title}` : `Start timer on ${card.title}`}
                        onClick={() => (running ? stop() : start(card.id))}
                      >
                        {running ? <StopIcon size={12} /> : <PlayIcon size={12} />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="panel panel--day" aria-label="Selected day">
            <div className="panel-head">
              <h2>{fullDay.format(dateFromKey(selectedDay))}</h2>
              {dayTotal > 0 && <span className="panel-count">{formatDuration(dayTotal)}</span>}
              <button type="button" className="btn btn--plain btn--small day-log-add" onClick={() => onLogTime(selectedDay)}>
                Log time
              </button>
            </div>
            {dueOnDay.length > 0 && (
              <ul className="rows rows--due" aria-label="Due this day">
                {dueOnDay.map(({ board, card, done }) => (
                  <li key={card.id} className="row" data-accent={board.color}>
                    <button type="button" className="row-main" onClick={() => onOpenCard(card.id)}>
                      <span className="row-title">{card.title}</span>
                      <span className="row-sub">{board.title}</span>
                    </button>
                    <span className={done ? 'row-due' : 'row-due is-soon'}>{done ? 'Done' : 'Due'}</span>
                  </li>
                ))}
              </ul>
            )}
            {finishedOnDay.length > 0 && (
              <ul className="rows rows--due" aria-label="Finished this day">
                {finishedOnDay.map(({ board, card, approximate }) => (
                  <li key={card.id} className="row" data-accent={board.color}>
                    <button type="button" className="row-main" onClick={() => onOpenCard(card.id)}>
                      <span className="row-title">{card.title}</span>
                      <span className="row-sub">{board.title}</span>
                    </button>
                    <span
                      className="row-due"
                      title={approximate ? 'Finished before rooost kept finish days. This is the last day it was tracked.' : undefined}
                    >
                      {approximate ? 'Last tracked' : 'Finished'}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {dayEntries.length === 0 ? (
              <p className="panel-empty">Nothing tracked on this day.</p>
            ) : (
              <ul className="rows">
                {dayEntries.map(({ session, seconds }) => (
                  <li key={session.id} className="row row--static">
                    {session.id === RUNNING_SESSION_ID ? (
                      <div className="row-main">
                        <span className="row-title">{session.cardTitle}</span>
                        <span className="row-sub">{boardNameOf(session.boardId, session.boardTitle)}</span>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="row-main"
                        aria-label={`Edit time for ${session.cardTitle}`}
                        onClick={() => onEditSession(session)}
                      >
                        <span className="row-title">{session.cardTitle}</span>
                        <span className="row-sub">
                          {session.boardId === FREE_BOARD_ID ? freeSubtitle(session) : boardNameOf(session.boardId, session.boardTitle)}
                          {session.manual ? ' · logged by hand' : ''}
                        </span>
                      </button>
                    )}
                    <span className="row-due">{formatDuration(seconds)}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={
                        session.id === RUNNING_SESSION_ID
                          ? `Discard running timer for ${session.cardTitle}`
                          : `Delete time log for ${session.cardTitle}`
                      }
                      onClick={() =>
                        session.id === RUNNING_SESSION_ID ? discard() : onDeleteSession(session.id)
                      }
                    >
                      <CloseIcon size={14} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
