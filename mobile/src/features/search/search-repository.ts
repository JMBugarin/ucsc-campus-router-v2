import { Campus } from '@/lib/campus/campus';
import { HousingIndex } from '@/lib/campus/housing';
import { compareNum, dartSort } from '@/lib/dart/sort';

import { Place, placeFromHit, placeFromHousing } from './place';

/** What the campus data makes of a schedule-style location such as `Kresge Acad 3201`. */
export type RoomResolution = {
  /** `building`, `online`, `tba` or `unknown`. */
  readonly kind: string;
  /** False when the building lists its rooms and this one is not among them. */
  readonly roomKnown: boolean | null;
};

export interface SearchRepository {
  /** Buildings and rooms matching something a person typed, best first. */
  search(query: string): Promise<Place[]>;
  /** Whether this location can be placed on the campus map. */
  resolve(location: string): Promise<RoomResolution>;
}

/** Searches the campus data bundled with the app, so it works with no connection. */
export class LocalSearchRepository implements SearchRepository {
  constructor(
    private readonly campus: () => Promise<Campus>,
    private readonly housing?: () => Promise<HousingIndex>,
  ) {}

  /**
   * Buildings, rooms, dorms and apartments, best first. A dorm counts for a little less, so "crown" opens Crown's
   * classroom building and "crown galileo" or "c9 apt 2" opens the dorm.
   */
  async search(query: string): Promise<Place[]> {
    const ranked: [Place, number][] = (await this.campus()).search(query, 6).map((hit) => [placeFromHit(hit), hit.score]);
    if (this.housing) {
      for (const [h, score] of (await this.housing()).search(query, 6)) ranked.push([placeFromHousing(h), score * 0.9]);
    }
    const order = dartSort(
      ranked.map((_, i) => i),
      (a, b) => {
        const byScore = compareNum(ranked[b]![1], ranked[a]![1]);
        return byScore !== 0 ? byScore : compareNum(a, b);
      },
    );
    return order.slice(0, 6).map((i) => ranked[i]![0]);
  }

  async resolve(location: string): Promise<RoomResolution> {
    const r = (await this.campus()).resolve(location);
    return { kind: r.kind, roomKnown: r.roomKnown };
  }
}
