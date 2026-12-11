import { useEffect, useState } from 'react';

const TICK_MS = 1000;

// The local time, updated once a second while `running`, so the session timer counts down between
// turns. The interval stops when `running` turns false and when the screen goes away.
export function useNow(running: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(tick);
  }, [running]);
  return now;
}
