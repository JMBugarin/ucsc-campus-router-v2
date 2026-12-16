import { Store } from '@/lib/store';

import type { Place } from '../search/place';

/** A place another tab wants the map to show (for example a class on Today). The map takes it and clears it. */
export class FocusedPlace extends Store<Place | null> {
  constructor() {
    super(null);
  }

  focus(place: Place): void {
    this.state = place;
  }

  clear(): void {
    this.state = null;
  }
}
