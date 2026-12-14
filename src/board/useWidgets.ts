import { useCallback, useEffect, useRef, useState } from 'react';
import { workspaceReducer, type WorkspaceAction } from './reducer';
import type { Workspace } from './types';
import { planWidgetAction, readWidgetAction, widgetSummary } from './widget';
import { claimInbox, listLinks, pushSummary, WidgetsNotSetUp, type WidgetLink } from './widgetCloud';
import type { WorkEvent } from './xp';

const SUMMARY_DELAY_MS = 3000;
const INBOX_EVERY_MS = 60_000;

export type WidgetState = { status: 'off' } | { status: 'missing' } | { status: 'ready'; links: WidgetLink[] };

type Options = {
  userId: string | null;
  /** False during the sample preview, which must never reach widgets. */
  enabled: boolean;
  workspace: Workspace | null;
  events: WorkEvent[] | null;
  dispatch: (action: WorkspaceAction) => void;
  notify: (message: string) => void;
};

/**
 * Keeps the widget summary fresh and applies what widgets asked for. Only runs for a
 * signed-in person with at least one widget link.
 */
export function useWidgets({ userId, enabled, workspace, events, dispatch, notify }: Options) {
  const [state, setState] = useState<WidgetState>({ status: 'off' });
  const latest = useRef(workspace);
  latest.current = workspace;

  const refresh = useCallback(async () => {
    if (!userId) return setState({ status: 'off' });
    try {
      setState({ status: 'ready', links: await listLinks() });
    } catch (error) {
      setState(error instanceof WidgetsNotSetUp ? { status: 'missing' } : { status: 'off' });
    }
  }, [userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const links = state.status === 'ready' ? state.links : [];
  const active = Boolean(userId && enabled && links.length > 0);
  const writable = active && links.some((link) => link.canWrite);

  // The summary follows the data a few seconds behind, so typing doesn't send a request per key.
  useEffect(() => {
    if (!active || !userId || !workspace || !events) return;
    const timeout = setTimeout(() => {
      void pushSummary(userId, widgetSummary(workspace, events, Date.now())).catch(() => undefined);
    }, SUMMARY_DELAY_MS);
    return () => clearTimeout(timeout);
  }, [active, userId, workspace, events]);

  const applying = useRef(false);
  const applyInbox = useCallback(async () => {
    if (applying.current || !latest.current) return;
    applying.current = true;
    try {
      const raw = await claimInbox();
      let current = latest.current;
      let applied = 0;
      const skipped: string[] = [];
      for (const item of raw) {
        const action = readWidgetAction(item);
        if (!action || !current) continue;
        const plan = planWidgetAction(current, action);
        if ('skip' in plan) {
          skipped.push(plan.skip);
          continue;
        }
        for (const step of plan.actions) {
          // Planned against the result so far, so later requests see earlier ones.
          current = workspaceReducer(current, step) ?? current;
          dispatch(step);
        }
        if (plan.actions.length > 0) applied += 1;
      }
      if (applied > 0 || skipped.length > 0) {
        const parts = [];
        if (applied > 0) parts.push(`Added ${applied} ${applied === 1 ? 'change' : 'changes'} from your widget`);
        if (skipped.length > 0) parts.push(`skipped ${skipped.length}: couldn’t find ${skipped[0]}`);
        notify(parts.join('; '));
      }
    } catch {
      // Offline or not set up: the requests wait in the inbox for next time.
    } finally {
      applying.current = false;
    }
  }, [dispatch, notify]);

  useEffect(() => {
    if (!writable) return;
    void applyInbox();
    const interval = setInterval(() => void applyInbox(), INBOX_EVERY_MS);
    const onFocus = () => void applyInbox();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [writable, applyInbox]);

  return { state, refresh };
}
