import type { EdgeInsets } from 'react-native-safe-area-context';

import { sheetGap } from '@/components/grabber';
import { isShort, isTight } from '@/components/keyboard';
import { tabBarHeight } from '@/components/tab-bar';
import { space } from '@/theme/scale';

/** The heights that a drag or a tap chooses. */
export const detents = ['peek', 'half', 'full'] as const;

/** `bar` leaves only the tab bar, for a page that fills the screen itself. */
export type Detent = (typeof detents)[number] | 'bar';

export const grabberHeight = 22;
export const headerGap = space.xs;

export type PanelLayout = {
  /** Beside the map with its full height, on a wide screen or on a low one. */
  side: boolean;
  left: number;
  width: number;
  bottom: number;
  heights: Record<Detent, number>;
  /** The space under the tabs, for the home indicator. */
  barPad: number;
  /** How far the tab bar, or a keyboard over the panel, covers the panel from below. */
  covered: number;
  /** The same from the bottom of the window, with a gap: where a message or a card above the tab bar ends. */
  clear: number;
};

type Window = { width: number; height: number; fontScale: number };

/**
 * Where the panel is and how high it can be. It goes above a [keyboard], except on a phone on its side: there only the
 * field and its results fit above the keyboard, so the panel stays and the keyboard covers its lower part.
 */
export function panelLayout({ width, height, fontScale }: Window, safe: EdgeInsets, keyboard: number): PanelLayout {
  const low = isShort(height);
  const side = low || width > 720;
  const gap = side && !low ? space.md : sheetGap;
  const left = Math.max(gap, safe.left);
  const room = width - left - Math.max(gap, safe.right);
  const share = width * 0.6;

  const covering = keyboard > 0 && isTight(height, keyboard);
  const above = keyboard > 0 && !covering;
  const bottom = above ? keyboard + sheetGap : gap;
  const barPad = above ? space.xxs : Math.max(space.xxs, safe.bottom - gap);
  const bar = tabBarHeight + barPad;

  const tallest = height - bottom - (side ? Math.max(gap, safe.top) : safe.top + gap);
  const header = Math.max(space.tapMin, 28 * Math.min(fontScale, 2)) + headerGap;
  const full = side ? tallest : Math.min(Math.round(height * 0.9), tallest);
  const peek = Math.min(full, Math.max(150, grabberHeight + header + bar));
  const half = Math.min(full, Math.max(peek, Math.round(height * 0.46)));
  return {
    side,
    left,
    // Too narrow for a map beside it, the panel takes the whole width.
    width: side && share >= 320 ? Math.min(392, share) : room,
    bottom,
    heights: { bar, peek: side ? full : peek, half: side ? full : half, full },
    barPad,
    covered: covering ? keyboard - bottom : bar,
    clear: (covering ? keyboard : bottom + bar) + space.sm,
  };
}

/**
 * The width that a page has for its rows. A row whose text needs more puts its parts under each other. Yoga does not
 * wrap them by itself after a change of the text size, because it keeps the first basis that it worked out.
 */
export const pageWidth = (window: Window): number => panelLayout(window, { top: 0, right: 0, bottom: 0, left: 0 }, 0).width - 2 * space.sm;

/** The next height, as a tap on the grabber chooses it. */
export const nextDetent = (detent: Detent): Detent => detents[(detents.indexOf(detent as (typeof detents)[number]) + 1) % detents.length]!;

/** The height nearest to where a drag ends. */
export const nearestDetent = (heights: Record<Detent, number>, at: number): Detent =>
  detents.reduce((best, d) => (Math.abs(heights[d] - at) < Math.abs(heights[best] - at) ? d : best));
