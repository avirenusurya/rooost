import { useEffect, useState } from 'react';
import { dateKeyFromToday } from './dates';

/** Today's date, YYYY-MM-DD, which moves on at midnight. */
export function useTodayKey(): string {
  const [today, setToday] = useState(() => dateKeyFromToday(0));
  useEffect(() => {
    const check = () => setToday(dateKeyFromToday(0));
    const now = new Date();
    const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
    const timeout = setTimeout(check, midnight - now.getTime() + 50);
    // Timers can stall while a laptop sleeps, so look again when the page comes back.
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearTimeout(timeout);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [today]);
  return today;
}
