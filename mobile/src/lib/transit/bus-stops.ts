import { GeoPoint } from '@/lib/campus/geo';
import { NameIndex } from '@/lib/campus/housing';

/** A campus bus stop as students name it: the METRO stops on both sides of the road together. */
export type BusStop = {
  readonly id: string;
  readonly name: string;
  readonly aliases: readonly string[];
  readonly point: GeoPoint;
  /** METRO's stop ids. */
  readonly stops: readonly string[];
};

/** The bundled stops (`assets/data/stops.json`), so finding one needs no connection. "Bus stops" finds them all. */
export function bundledBusStops(): NameIndex<BusStop> {
  const stops: { id: string; name: string; lat: number; lon: number; stops: string[] }[] = require('../../../assets/data/stops.json');
  return new NameIndex(
    stops.map((s) => ({
      id: s.id,
      name: s.name,
      aliases: [`${s.name} METRO bus stops`],
      point: new GeoPoint(s.lat, s.lon),
      stops: s.stops,
    })),
  );
}
