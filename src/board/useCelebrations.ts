import { useCallback, useEffect, useRef, useState } from 'react';
import { toDateKey } from './dates';
import { goalProgress, goalsOfYear } from './goals';
import type { WorkspaceAction } from './reducer';
import { doneColumnOf, type Workspace } from './types';
import { formatXp, levelInfo, type XpModel } from './xp';

export type Floater = { id: number; text: string };
export type Celebration = { id: number; title: string; text: string };

const FLOATER_MS = 2600;
const CELEBRATION_MS = 7000;

function doneIds(workspace: Workspace): Set<string> {
  return new Set(workspace.boards.flatMap((board) => doneColumnOf(board)?.cardIds ?? []));
}

type Options = {
  workspace: Workspace | null;
  xp: XpModel | null;
  /** From useWorkspace; a change means the workspace was swapped, not changed by hand. */
  generation: number;
  /** While a drag is under way, cards pass through Done without being finished. */
  paused: boolean;
  gamify: boolean;
  dispatchQuiet: (action: WorkspaceAction) => void;
};

/**
 * Notices finished cards, new levels and reached goals. Only changes made in
 * this visit are celebrated: after a load, sync, import or undo, whatever is
 * already true becomes the new baseline, quietly.
 */
export function useCelebrations({ workspace, xp, generation, paused, gamify, dispatchQuiet }: Options) {
  const [floater, setFloater] = useState<Floater | null>(null);
  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const seenGeneration = useRef<number | null>(null);
  const previousDone = useRef<Set<string>>(new Set());
  const counter = useRef(0);

  useEffect(() => {
    if (!workspace || !xp || paused) return;

    const done = doneIds(workspace);
    const baseline = seenGeneration.current !== generation;
    seenGeneration.current = generation;

    if (!baseline && gamify) {
      const added = [...done].filter((id) => !previousDone.current.has(id));
      const event = added.length > 0 ? xp.taskXp.get(added[added.length - 1]) : undefined;
      if (event) {
        const names = event.skillIds
          .map((id) => workspace.skills.find((skill) => skill.id === id))
          .filter((skill) => skill !== undefined)
          .map((skill) => `${skill.icon ? `${skill.icon} ` : ''}${skill.name}`);
        counter.current += 1;
        setFloater({
          id: counter.current,
          text: event.capped
            ? '+0 XP · quick-task limit for today'
            : `+${formatXp(event.xp)} XP${names.length > 0 ? ` · ${names.join(', ')}` : ''}`,
        });
      }
    }
    previousDone.current = done;

    const levels: Record<string, number> = {};
    let best: { name: string; level: number } | null = null;
    for (const skill of workspace.skills) {
      const level = levelInfo(xp.bySkill.get(skill.id) ?? 0).level;
      if (level <= skill.celebratedLevel) continue;
      levels[skill.id] = level;
      if (!best || level > best.level) best = { name: skill.name, level };
    }

    const today = new Date();
    const todayKey = toDateKey(today);
    const reached = goalsOfYear(workspace.goals, today.getFullYear()).filter(
      (goal) =>
        !goal.celebrated &&
        (gamify || goal.metric !== 'xp') &&
        todayKey >= goal.startDay &&
        goalProgress(goal, xp.events, workspace, today.getTime()).reached,
    );

    if (!baseline) {
      counter.current += 1;
      if (reached.length > 0) {
        setCelebration({
          id: counter.current,
          title: reached.length === 1 ? `You reached “${reached[0].title}”` : `You reached ${reached.length} goals`,
          text: 'That’s a goal for the year, done.',
        });
      } else if (best && gamify) {
        setCelebration({
          id: counter.current,
          title: `${best.name} reached level ${best.level}`,
          text: 'Keep going at your own pace.',
        });
      }
    }

    if (Object.keys(levels).length > 0) dispatchQuiet({ type: 'markCelebrated', levels });
    if (reached.length > 0) dispatchQuiet({ type: 'markGoalsCelebrated', ids: reached.map((goal) => goal.id) });
  }, [workspace, xp, generation, paused, gamify, dispatchQuiet]);

  useEffect(() => {
    if (!floater) return;
    const timer = setTimeout(() => setFloater(null), FLOATER_MS);
    return () => clearTimeout(timer);
  }, [floater]);

  useEffect(() => {
    if (!celebration) return;
    const timer = setTimeout(() => setCelebration(null), CELEBRATION_MS);
    return () => clearTimeout(timer);
  }, [celebration]);

  const dismissCelebration = useCallback(() => setCelebration(null), []);

  return { floater, celebration, dismissCelebration };
}
