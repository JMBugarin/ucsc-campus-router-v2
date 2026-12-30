import { nearestDetent, nextDetent, pageWidth, panelLayout } from './panel-layout';

const none = { top: 0, right: 0, bottom: 0, left: 0 };
const upright = { width: 402, height: 874, fontScale: 1 };
const notch = { top: 59, right: 0, bottom: 34, left: 0 };

it('is a sheet with three heights on an upright phone, 8 points from its edges', () => {
  const { side, left, width, bottom, heights } = panelLayout(upright, notch, 0);
  expect({ side, left, width, bottom }).toEqual({ side: false, left: 8, width: 386, bottom: 8 });
  expect(heights).toEqual({ peek: 164, half: 402, full: 787 });
});

it('is 150 points high at least, 46 and 90 percent', () => {
  expect(panelLayout({ width: 375, height: 667, fontScale: 1 }, { ...none, top: 20 }, 0).heights).toEqual({ peek: 150, half: 307, full: 600 });
});

it('shows a title or a search field in the largest text at its lowest height', () => {
  const { heights } = panelLayout({ width: 320, height: 568, fontScale: 3 }, { ...none, bottom: 34 }, 0);
  expect(heights.peek).toBe(22 + (3 * 21 + 24) + 8 + 82);
  expect(heights.half).toBeGreaterThanOrEqual(heights.peek);
});

it.each([
  ['a phone on its side', { width: 874, height: 402, fontScale: 1 }, { top: 0, right: 59, bottom: 21, left: 59 }, { left: 59, width: 392, bottom: 8, high: 386 }],
  ['a small phone on its side', { width: 568, height: 320, fontScale: 1 }, none, { left: 8, width: 340.8, bottom: 8, high: 304 }],
  ['a tablet', { width: 820, height: 1180, fontScale: 1 }, { ...none, top: 24, bottom: 20 }, { left: 16, width: 392, bottom: 16, high: 1140 }],
])('is a side panel with one height on %s', (_, window, safe, { left, width, bottom, high }) => {
  const layout = panelLayout(window, safe, 0);
  expect(layout).toMatchObject({ side: true, left, width, bottom });
  expect([layout.heights.peek, layout.heights.half, layout.heights.full]).toEqual([high, high, high]);
});

it('is a sheet in the half of a split screen, so that a part of the map stays free', () => {
  expect(panelLayout({ width: 411, height: 420, fontScale: 1 }, none, 0)).toMatchObject({
    side: false, left: 8, width: 395, bottom: 8, heights: { peek: 150, half: 193, full: 378 },
  });
});

it('goes above the keyboard without its tab bar, but stays behind one on a phone on its side', () => {
  expect(panelLayout(upright, notch, 0)).toMatchObject({ bar: 82, covered: 82, clear: 102 });
  expect(panelLayout(upright, notch, 336)).toMatchObject({ bottom: 344, heights: { full: 463 }, bar: 0, covered: 0, clear: 356 });
  expect(panelLayout({ width: 874, height: 402, fontScale: 1 }, { ...none, bottom: 21 }, 224)).toMatchObject({ bottom: 8, covered: 216, clear: 236 });
});

it('goes from one height to the next, and from a drag to the nearest', () => {
  expect([nextDetent('peek'), nextDetent('half'), nextDetent('full')]).toEqual(['half', 'full', 'peek']);
  const { heights } = panelLayout(upright, notch, 0);
  expect([100, 270, 290, 590, 600, 900].map((at) => nearestDetent(heights, at))).toEqual(['peek', 'peek', 'half', 'half', 'full', 'full']);
});

it('says how much room the rows of a page have', () => {
  expect(pageWidth(upright)).toBe(362);
  expect(pageWidth({ width: 320, height: 640, fontScale: 1 })).toBe(280);
  expect(pageWidth({ width: 820, height: 1180, fontScale: 1 })).toBe(368);
});
