import { Store } from '@/lib/store';

import type { Category } from '../../../../web/src/design/tokens';
import type { Place } from '../search/place';

/** What the search of the Map page lists: the results for [text], else the places of [category]. */
export class MapSearch extends Store<{ readonly text: string; readonly category: Category | null }> {
  constructor() {
    super({ text: '', category: null });
  }

  type(text: string): void {
    this.state = { text, category: null };
  }

  pick(category: Category | null): void {
    this.state = { text: '', category };
  }

  clear(): void {
    this.type('');
  }
}

/** The place that the map marks and the Map page describes, for all pages. */
export class FocusedPlace extends Store<Place | null> {
  constructor(
    private readonly search: MapSearch,
    private readonly opened: (place: Place) => void,
  ) {
    super(null);
  }

  /** Opens a place from outside of the search, such as a pin or a class of the schedule. */
  focus(place: Place): void {
    const { text, category } = this.search.state;
    if (text !== '' || category !== null) this.search.clear();
    this.choose(place);
  }

  /** Opens a place of the search, which stays as it is for the way back. */
  choose(place: Place): void {
    this.state = place;
    this.opened(place);
  }

  clear(): void {
    this.state = null;
  }
}
