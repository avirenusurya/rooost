import { useMemo, useState } from 'react';
import { toDateKey } from '../board/dates';
import {
  formatGoalValue,
  formatTarget,
  goalProgress,
  goalsOfYear,
  MAX_GOALS_PER_YEAR,
  paceText,
  projectionText,
  type GoalProgress,
} from '../board/goals';
import type { Goal, Workspace } from '../board/types';
import type { WorkEvent } from '../board/xp';
import { ChevronRightIcon, PlusIcon } from './Icons';

type GoalsPanelProps = {
  workspace: Workspace;
  events: WorkEvent[];
  now: number;
  gamify: boolean;
  onNew: () => void;
  onOpen: (id: string) => void;
  onCarryOver: (fromYear: number) => void;
};

function GoalRow({ goal, progress, todayKey, onOpen }: { goal: Goal; progress: GoalProgress; todayKey: string; onOpen: () => void }) {
  const share = Math.min(1, progress.value / goal.target);
  const pendingShare = Math.min(1 - share, progress.pending / goal.target);
  const projection = projectionText(goal, progress);
  return (
    <li>
      <button type="button" className={progress.reached ? 'goal-row is-reached' : 'goal-row'} onClick={onOpen}>
        <span className="goal-row-head">
          <span className="goal-row-title">{goal.title}</span>
          <span className="goal-row-figure">
            {formatGoalValue(goal, progress.value)} <small>of {formatTarget(goal)}</small>
          </span>
        </span>
        <span
          className="goal-bar"
          role="progressbar"
          aria-label={goal.title}
          aria-valuemin={0}
          aria-valuemax={goal.target}
          aria-valuenow={Math.min(goal.target, progress.value)}
          aria-valuetext={`${formatGoalValue(goal, progress.value)} of ${formatTarget(goal)}`}
        >
          <i style={{ width: `${share * 100}%` }} />
          {pendingShare > 0 && <i className="goal-bar-pending" style={{ width: `${pendingShare * 100}%` }} />}
          {!progress.reached && <b style={{ left: `${Math.min(1, progress.expected / goal.target) * 100}%` }} aria-hidden="true" />}
        </span>
        <span className="goal-row-pace">
          {progress.nothingCounts ? 'Nothing counts toward this yet. Choose what does' : paceText(goal, progress, todayKey)}
          {!progress.nothingCounts && projection && <span className="goal-row-projection"> · {projection}</span>}
        </span>
      </button>
    </li>
  );
}

export function GoalsPanel({ workspace, events, now, gamify, onNew, onOpen, onCarryOver }: GoalsPanelProps) {
  const [showPast, setShowPast] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const today = new Date(now);
  const year = today.getFullYear();
  const todayKey = toDateKey(today);
  const visible = (goal: Goal) => gamify || goal.metric !== 'xp';

  const current = goalsOfYear(workspace.goals, year).filter(visible);
  const lastYear = goalsOfYear(workspace.goals, year - 1).filter(visible);
  const past = workspace.goals.filter((goal) => goal.year < year && !goal.archived && visible(goal));
  const archived = workspace.goals.filter((goal) => goal.year === year && goal.archived && visible(goal));
  const full = goalsOfYear(workspace.goals, year).length >= MAX_GOALS_PER_YEAR;

  const progressOf = useMemo(() => {
    const cache = new Map<string, GoalProgress>();
    return (goal: Goal) => {
      let found = cache.get(goal.id);
      if (!found) {
        found = goalProgress(goal, events, workspace, now);
        cache.set(goal.id, found);
      }
      return found;
    };
  }, [events, workspace, now]);

  const pastYears = [...new Set(past.map((goal) => goal.year))].sort((a, b) => b - a);

  return (
    <section className="panel panel--goals" aria-label={`Goals ${year}`}>
      <div className="panel-head">
        <h2>Goals {year}</h2>
        <button
          type="button"
          className="btn btn--soft btn--small"
          disabled={full}
          title={full ? `You have ${MAX_GOALS_PER_YEAR} goals this year. Archive one to add another.` : undefined}
          onClick={onNew}
        >
          <PlusIcon size={14} />
          New goal
        </button>
      </div>

      {current.length === 0 && lastYear.length > 0 && (
        <div className="goals-new-year">
          <p>
            <b>Set your {year} goals.</b> Carry over last year’s {lastYear.length} {lastYear.length === 1 ? 'goal' : 'goals'}{' '}
            to start fresh from January 1, with unfinished cards moved along.
          </p>
          <button type="button" className="btn btn--dark btn--small" onClick={() => onCarryOver(year - 1)}>
            Carry over
          </button>
        </div>
      )}

      {current.length === 0 && lastYear.length === 0 && (
        <p className="panel-empty">
          Something to reach by December, like “Run 500 km” or “200 hours of Spanish”. Your work counts toward it as
          you go.
        </p>
      )}

      {current.length > 0 && (
        <ul className="goal-list">
          {current.map((goal) => (
            <GoalRow key={goal.id} goal={goal} progress={progressOf(goal)} todayKey={todayKey} onOpen={() => onOpen(goal.id)} />
          ))}
        </ul>
      )}
      {full && <p className="goal-help">That’s {MAX_GOALS_PER_YEAR} goals for this year. Archive one to add another.</p>}

      {archived.length > 0 && (
        <div className="skills-archived">
          <button type="button" className="skill-archived-toggle" aria-expanded={showArchived} onClick={() => setShowArchived((value) => !value)}>
            <ChevronRightIcon size={14} />
            Archived ({archived.length})
          </button>
          {showArchived && (
            <ul className="goal-list">
              {archived.map((goal) => (
                <GoalRow key={goal.id} goal={goal} progress={progressOf(goal)} todayKey={todayKey} onOpen={() => onOpen(goal.id)} />
              ))}
            </ul>
          )}
        </div>
      )}

      {pastYears.length > 0 && (
        <div className="skills-archived">
          <button type="button" className="skill-archived-toggle" aria-expanded={showPast} onClick={() => setShowPast((value) => !value)}>
            <ChevronRightIcon size={14} />
            {pastYears.length === 1 ? `${pastYears[0]} in review` : 'Past years'}
          </button>
          {showPast &&
            pastYears.map((pastYear) => (
              <div key={pastYear} className="goals-past">
                {pastYears.length > 1 && <h3>{pastYear}</h3>}
                <ul className="goal-list">
                  {past
                    .filter((goal) => goal.year === pastYear)
                    .map((goal) => (
                      <GoalRow key={goal.id} goal={goal} progress={progressOf(goal)} todayKey={todayKey} onOpen={() => onOpen(goal.id)} />
                    ))}
                </ul>
              </div>
            ))}
        </div>
      )}
    </section>
  );
}
