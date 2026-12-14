import { useEffect, useState } from 'react';
import { AWAY_AFTER_MS } from './manual';

const LAST_SEEN_KEY = 'rooost.lastSeen';

function readLastSeen(): number | null {
  try {
    return Number(localStorage.getItem(LAST_SEEN_KEY)) || null;
  } catch {
    return null;
  }
}

function writeLastSeen() {
  try {
    localStorage.setItem(LAST_SEEN_KEY, String(Date.now()));
  } catch {
    // Without storage there's no gap to spot; the 3-hour check still runs.
  }
}

/**
 * When rooost last ran, if a long gap followed while a timer was going: the computer
 * slept or the tab was closed. A hidden tab keeps ticking (slowly), so working in
 * another app with the timer on never counts as away.
 */
/** `enabled` is false until the workspace is loaded, and during the sample preview. */
export function useAway(timerStartedAt: number | null, enabled: boolean): [number | null, () => void] {
  const [awayFrom, setAwayFrom] = useState<number | null>(null);

  useEffect(() => {
    // Until the workspace has loaded there's no timer to judge, and writing "seen now"
    // early would hide the very gap we're looking for.
    if (!enabled) return;
    const check = () => {
      const last = readLastSeen();
      if (timerStartedAt !== null && last !== null && last > timerStartedAt && Date.now() - last > AWAY_AFTER_MS) {
        setAwayFrom(last);
      }
      writeLastSeen();
    };
    check();
    const interval = setInterval(check, 60_000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('pagehide', writeLastSeen);
    return () => {
      clearInterval(interval);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('pagehide', writeLastSeen);
    };
  }, [timerStartedAt, enabled]);

  return [awayFrom, () => setAwayFrom(null)];
}
