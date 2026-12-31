import type { Prefs } from '@/lib/storage/prefs';
import { Store } from '@/lib/store';

import { isSnapshot, type Snapshot } from '../../../../web/src/data/hours';
import { initialHours, setHoursSnapshot } from '../../../../web/src/data/placeHours';

const url = 'https://jmbugarin.github.io/ucsc-campus-router-v2/data/hours.json';
const saved = 'hours.snapshot';
const attempted = 'hours.attempt';

class CampusHours extends Store<Snapshot> {
  constructor() {
    super(initialHours);
  }

  private accept(value: unknown): boolean {
    if (!isSnapshot(value) || value.read < this.state.read || !Object.keys(initialHours.places).every(id => value.places[id])) return false;
    this.state = value;
    setHoursSnapshot(value);
    return true;
  }

  async refresh(prefs: Prefs, now = Date.now(), request = fetch) {
    try {
      const cached = prefs.getString(saved);
      if (cached && this.state === initialHours) this.accept(JSON.parse(cached));
    } catch {
      // A damaged cache can still be replaced by today's download.
    }
    try {
      const last = prefs.getInt(attempted);
      if (last !== null && now - last < 86400000) return;
      await prefs.setInt(attempted, now);
      const response = await request(url, { credentials: 'omit', referrerPolicy: 'no-referrer' });
      if (!response.ok) return;
      const value: unknown = await response.json();
      if (this.accept(value)) await prefs.setString(saved, JSON.stringify(value));
    } catch {
      // The last verified snapshot remains available offline.
    }
  }
}

export const campusHours = new CampusHours();
