import { dartMod, dartRound, doubleToString } from '../dart/num';

const compass = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];

const rad = (d: number) => (d * Math.PI) / 180;

export class GeoPoint {
  constructor(
    readonly lat: number,
    readonly lon: number,
  ) {}

  /** Great-circle distance in metres. */
  metresTo(o: GeoPoint): number {
    const dLat = rad(o.lat - this.lat);
    const dLon = rad(o.lon - this.lon);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(this.lat)) * Math.cos(rad(o.lat)) * Math.sin(dLon / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(h));
  }

  /** Eight-point compass direction from here to [o], such as `south-west`. */
  compassTo(o: GeoPoint): string {
    const dLon = rad(o.lon - this.lon);
    const y = Math.sin(dLon) * Math.cos(rad(o.lat));
    const x = Math.cos(rad(this.lat)) * Math.sin(rad(o.lat)) - Math.sin(rad(this.lat)) * Math.cos(rad(o.lat)) * Math.cos(dLon);
    const deg = dartMod((Math.atan2(y, x) * 180) / Math.PI + 360, 360);
    return compass[dartMod(dartRound(deg / 45), 8)]!;
  }

  equals(other: GeoPoint | null | undefined): boolean {
    return other != null && other.lat === this.lat && other.lon === this.lon;
  }

  toString(): string {
    return `${doubleToString(this.lat)},${doubleToString(this.lon)}`;
  }
}
