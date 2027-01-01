import { useEffect, useState } from 'react';

import { useServices, useStore } from '@/app-services';

const statusUrl = 'https://gbfs.bcycle.com/bcycle_santacruz/station_status.json';

export type StationStatus = { readonly bikes: number; readonly docks: number; readonly renting: boolean };

/** An older count says nothing about the bikes there now. */
const oldMs = 10 * 60_000;

type Feed = { last_updated?: unknown; data?: { stations?: { last_reported?: unknown; station_id?: unknown; num_bikes_available?: unknown; num_docks_available?: unknown; is_renting?: unknown }[] } };

const isCount = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0;

/** What BCycle's public feed says about one station now. Null is a station with no good or recent numbers. */
export async function stationStatus(id: string, signal?: AbortSignal): Promise<StationStatus | null> {
  const reply = await fetch(statusUrl, { signal });
  if (!reply.ok) throw new Error(`BCycle answered ${reply.status}`);
  const { data, last_updated: updated } = (await reply.json()) as Feed;
  const found = data?.stations?.find((s) => s.station_id === id);
  const [bikes, docks] = [found?.num_bikes_available, found?.num_docks_available];
  const reported = found?.last_reported ?? updated;
  if (!isCount(bikes) || !isCount(docks) || typeof reported !== 'number' || Date.now() - reported * 1000 > oldMs) return null;
  return { bikes, docks, renting: Number(found!.is_renting) === 1 };
}

/** The station's numbers, asked for again each minute while the page shows them. */
export function useStation(id: string): StationStatus | 'loading' | 'failed' {
  const minute = useStore(useServices().now);
  const [answer, setAnswer] = useState<{ id: string; status: StationStatus | 'failed' }>();
  useEffect(() => {
    let gone = false;
    const request = new AbortController();
    const timer = setTimeout(() => request.abort(), 10_000);
    stationStatus(id, request.signal)
      .catch(() => null)
      .then((status) => {
        if (!gone) setAnswer({ id, status: status ?? 'failed' });
      })
      .finally(() => clearTimeout(timer));
    return () => {
      gone = true;
      clearTimeout(timer);
      request.abort();
    };
  }, [id, minute]);
  return answer?.id === id ? answer.status : 'loading';
}
