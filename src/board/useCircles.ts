import { useCallback, useEffect, useRef, useState } from 'react';
import { contribution, weekStats } from './social';
import {
  CirclesNotSetUp,
  ensureProfile,
  loadCircles,
  loadGoals,
  publishProgress,
  publishStats,
  updateProfile,
  type Circle,
  type Invite,
  type MyProfile,
  type SharedGoal,
} from './socialCloud';
import type { Workspace } from './types';
import type { WorkEvent } from './xp';

const PUBLISH_DELAY_MS = 5000;

export type CirclesState =
  | { status: 'off' }
  | { status: 'missing' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; me: MyProfile; circles: Circle[]; invites: Invite[]; goals: SharedGoal[] };

type Options = {
  userId: string | null;
  /** False during the sample preview: nothing from it may ever reach other people. */
  enabled: boolean;
  /** Becomes true the first time the Profile page is shown; nothing loads before that. */
  wanted: boolean;
  workspace: Workspace | null;
  events: WorkEvent[] | null;
};

/**
 * Your circles, invites and shared goals, and the numbers you publish to them: this
 * week's stats (only if you turned sharing on) and your part of each shared goal.
 */
export function useCircles({ userId, enabled, wanted, workspace, events }: Options) {
  const [state, setState] = useState<CirclesState>({ status: 'off' });
  const started = useRef(false);
  if (wanted) started.current = true;
  const name = workspace?.profile.name ?? '';
  const emoji = workspace?.profile.emoji ?? '🌱';
  const latestName = useRef({ name, emoji });
  latestName.current = { name, emoji };

  const refresh = useCallback(async () => {
    if (!userId || !enabled || !started.current) return setState({ status: 'off' });
    try {
      const me = await ensureProfile(latestName.current.name, latestName.current.emoji);
      const { circles, invites } = await loadCircles(userId);
      const goals = await loadGoals(circles.map((circle) => circle.id));
      setState({ status: 'ready', me, circles, invites, goals });
    } catch (error) {
      setState(error instanceof CirclesNotSetUp ? { status: 'missing' } : { status: 'error' });
    }
  }, [userId, enabled]);

  useEffect(() => {
    if (wanted && state.status === 'off' && userId && enabled) {
      setState({ status: 'loading' });
      void refresh();
    }
  }, [wanted, userId, enabled, state.status, refresh]);

  // Signing out or into another account starts over.
  useEffect(() => {
    setState({ status: 'off' });
  }, [userId]);

  // New invites and members arrive when you come back to the tab.
  useEffect(() => {
    if (state.status !== 'ready') return;
    const onFocus = () => void refresh();
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [state.status, refresh]);

  const ready = state.status === 'ready' ? state : null;

  // Your circle name and emoji follow your profile.
  useEffect(() => {
    if (!ready || !enabled || (ready.me.name === name && ready.me.emoji === emoji)) return;
    const timeout = setTimeout(() => {
      void updateProfile(ready.me.userId, { name, emoji })
        .then(() =>
          setState((current) =>
            current.status === 'ready'
              ? {
                  ...current,
                  me: { ...current.me, name, emoji },
                  // Your own entry in each circle changes along with it, without a reload.
                  circles: current.circles.map((circle) => ({
                    ...circle,
                    members: circle.members.map((member) =>
                      member.userId === current.me.userId ? { ...member, name: name || 'Someone', emoji } : member,
                    ),
                  })),
                }
              : current,
          ),
        )
        .catch(() => undefined);
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [ready, enabled, name, emoji]);

  // Numbers follow your work a few seconds behind, and only when they changed.
  const sent = useRef(new Map<string, string>());
  useEffect(() => {
    if (!ready || !enabled || !workspace || !events) return;
    const timeout = setTimeout(() => {
      const me = ready.me.userId;
      if (ready.me.shareStats && ready.circles.length > 0) {
        const stats = weekStats(workspace, events, Date.now());
        const key = JSON.stringify(stats);
        if (sent.current.get('stats') !== key) {
          void publishStats(me, stats).then(() => sent.current.set('stats', key)).catch(() => undefined);
        }
      }
      const changed = ready.goals
        .map((goal) => ({ goalId: goal.id, value: contribution(goal, events, workspace.circleLinks) }))
        .filter(({ goalId, value }) => {
          const stored = ready.goals.find((goal) => goal.id === goalId)?.progress.find((item) => item.userId === me);
          return stored?.value !== value;
        });
      const key = JSON.stringify(changed);
      if (changed.length > 0 && sent.current.get('goals') !== key) {
        void publishProgress(me, changed).then(() => sent.current.set('goals', key)).catch(() => undefined);
      }
    }, PUBLISH_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [ready, enabled, workspace, events]);

  const setShareStats = useCallback(
    async (shareStats: boolean) => {
      if (!ready) return;
      await updateProfile(ready.me.userId, { shareStats });
      sent.current.delete('stats');
      setState((current) => (current.status === 'ready' ? { ...current, me: { ...current.me, shareStats } } : current));
    },
    [ready],
  );

  return { state, refresh, setShareStats };
}
