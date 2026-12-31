import type { Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

import { isSnapshot, newestHours, type Snapshot } from '../../../../web/src/data/hours';
import { initialHours, setHoursSnapshot } from '../../../../web/src/data/placeHours';

const url = 'https://jmbugarin.github.io/ucsc-campus-router-v2/data/hours.json';
const saved = 'hours.snapshot';
const attempted = 'hours.attempt';
const dayMs = 86_400_000;

class CampusHours extends Store<Snapshot> {
  constructor() {
    super(initialHours);
  }

  private accept(value: unknown, now: number): boolean {
    // A file from the future would hold back each later one. A day is for time zones.
    const latest = new Date(now + dayMs).toISOString().slice(0, 10);
    if (!isSnapshot(value) || value.read < this.state.read || value.read > latest) return false;
    this.state = newestHours(this.state, value);
    setHoursSnapshot(this.state);
    return true;
  }

  async refresh(prefs: Prefs, now = Date.now(), request = fetch) {
    try {
      const cached = prefs.getString(saved);
      if (cached && this.state === initialHours) this.accept(JSON.parse(cached), now);
    } catch {
      // A damaged cache can still be replaced by today's download.
    }
    try {
      const last = prefs.getInt(attempted);
      if (last !== null && now >= last && now - last < dayMs) return;
      await prefs.setInt(attempted, now);
      const response = await request(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) return;
      const value: unknown = await response.json();
      if (this.accept(value, now)) await prefs.setString(saved, JSON.stringify(this.state));
    } catch {
      // The last verified snapshot remains available offline.
    }
  }
}

export const campusHours = new CampusHours();
