import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { useServices } from '@/app-services';
import type { Departures } from '@/lib/transit/transit-client';

/** The service asks METRO once a minute. */
export const pollMs = 20_000;
/** How long an answer still counts when the next ones fail. The service calls a prediction stale at the same age. */
export const keepMs = 90_000;

export type DeparturesState =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'ready'; readonly platforms: readonly Departures[]; /** Milliseconds since 1970. */ readonly now: number };

/** The next buses at [stops], asked again every 20 s while the app is open. */
export function useDepartures(stops: readonly string[]): { state: DeparturesState; retry: () => void } {
  const { transit, clock } = useServices();
  const key = stops.join();
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<{ platforms: readonly Departures[]; at: number } | null>(null);
  const [now, setNow] = useState(clock);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (transit === null) return;
    let run = 0;
    let timer: ReturnType<typeof setInterval> | null = null;
    const poll = async () => {
      const mine = run;
      const platforms = await Promise.all(key.split(',').map((stop) => transit.departures(stop))).catch(() => null);
      if (mine !== run) return;
      setNow(clock());
      setFailed(platforms === null);
      if (platforms !== null) setAnswer({ platforms, at: clock() });
    };
    const start = () => {
      if (timer !== null) return;
      void poll();
      timer = setInterval(() => void poll(), pollMs);
    };
    const stop = () => {
      run += 1;
      if (timer !== null) clearInterval(timer);
      timer = null;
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
  if (answer !== null && now - answer.at < keepMs) return { state: { kind: 'ready', platforms: answer.platforms, now }, retry };
  return { state: { kind: failed ? 'failed' : 'loading' }, retry };
}
