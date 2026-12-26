import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useServices } from '@/app-services';
import type { Departures } from '@/lib/transit/transit-client';

/** The service asks METRO once a minute. */
export const pollMs = 20_000;
/** How long an answer still counts when the next ones fail. */
export const keepMs = 90_000;

/** What the service said about each stop, and when, in milliseconds since 1970. */
export type Answer = { readonly platforms: readonly Departures[]; readonly at: number };

/**
 * The service's last answer about [stops], asked for again every 20 s while the app is open. [now] moves every second,
 * so the times also age while the next answer is late or missing.
 */
export function useDepartures(stops: readonly string[]): {
  /** Null before the first answer, and once the last one is too old. */
  answer: Answer | null;
  /** The last request failed. */
  failed: boolean;
  now: number;
  retry: () => void;
} {
  const { transit, clock } = useServices();
  const key = stops.join();
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [now, setNow] = useState(clock);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (transit === null) return;
    let run = 0;
    let timers: ReturnType<typeof setInterval>[] = [];
    const poll = async () => {
      const mine = run;
      const platforms = await Promise.all(key.split(',').map((stop) => transit.departures(stop))).catch(() => null);
      if (mine !== run) return;
      setNow(clock());
      setFailed(platforms === null);
      if (platforms !== null) setAnswer({ platforms, at: clock() });
    };
    const start = () => {
      if (timers.length > 0) return;
      void poll();
      timers = [setInterval(() => void poll(), pollMs), setInterval(() => setNow(clock()), 1000)];
    };
    const stop = () => {
      run += 1;
      timers.forEach(clearInterval);
      timers = [];
    };
    if (AppState.currentState !== 'background') start();
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') stop();
      if (next !== 'active') return;
      setNow(clock());
      start();
    });
    return () => {
      stop();
      subscription.remove();
    };
  }, [transit, clock, key, attempt]);

  const retry = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };
  return { answer: answer !== null && now - answer.at < keepMs ? answer : null, failed, now, retry };
}
