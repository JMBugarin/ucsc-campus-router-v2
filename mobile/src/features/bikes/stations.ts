import { useEffect, useState } from 'react';

import { useServices, useStore } from '@/app-services';

const statusUrl = 'https://gbfs.bcycle.com/bcycle_santacruz/station_status.json';

export type StationStatus = { readonly bikes: number; readonly docks: number; readonly renting: boolean };

type Feed = { data?: { stations?: { station_id?: unknown; num_bikes_available?: unknown; num_docks_available?: unknown; is_renting?: unknown }[] } };

/** What BCycle's public feed says about one station now. Null is a station that the feed does not have. */
export async function stationStatus(id: string, signal?: AbortSignal): Promise<StationStatus | null> {
  const reply = await fetch(statusUrl, { signal });
  if (!reply.ok) throw new Error(`BCycle answered ${reply.status}`);
  const { data } = (await reply.json()) as Feed;
  const found = data?.stations?.find((s) => s.station_id === id);
  if (typeof found?.num_bikes_available !== 'number' || typeof found.num_docks_available !== 'number') return null;
  return { bikes: found.num_bikes_available, docks: found.num_docks_available, renting: Number(found.is_renting) === 1 };
}

/** The station's numbers, asked for again each minute while the page shows them. */
export function useStation(id: string): StationStatus | 'loading' | 'failed' {
  const minute = useStore(useServices().now);
  const [answer, setAnswer] = useState<{ id: string; status: StationStatus | 'failed' }>();
  useEffect(() => {
    const request = new AbortController();
    const timer = setTimeout(() => request.abort(), 10_000);
    stationStatus(id, request.signal)
      .catch(() => null)
      .then((status) => setAnswer((before) => {
        if (request.signal.aborted && status === null && before?.id === id) return before;
        return { id, status: status ?? 'failed' };
      }))
      .finally(() => clearTimeout(timer));
    return () => {
      clearTimeout(timer);
      request.abort();
    };
  }, [id, minute]);
  return answer?.id === id ? answer.status : 'loading';
}
