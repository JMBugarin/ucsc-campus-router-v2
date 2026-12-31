import { screen } from 'expo-router/testing-library';
import { Dimensions, StyleSheet, type ViewStyle } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { panelLayout } from '@/components/panel-layout';
import { tabBarHeight } from '@/components/tab-bar';
import { addBy, goToTab, openApp, tapLabel, tapText } from '@/test/app';
import { meeting, mondayNoon } from '@/test/helpers';
import { TestRig } from '@/test/rig';

const phones = {
  'an iPhone 17': { width: 402, height: 874, scale: 3 },
  'an iPhone SE': { width: 375, height: 667, scale: 2 },
  'an iPhone SE on its side': { width: 667, height: 375, scale: 2 },
  'an Android phone 320 dp wide': { width: 320, height: 640, scale: 2 },
  'an iPad mini': { width: 744, height: 1133, scale: 2 },
};

const everyDay = [0, 1, 2, 3, 4, 5, 6];

const rig = () =>
  new TestRig({
    stored: [
      meeting({ days: everyDay }),
      meeting({ course: 'ABC 20', start: '16:00', end: '17:05', location: 'Thim Lecture 003', days: everyDay }),
    ],
    now: mondayNoon,
  });

const window = Dimensions.get('window');
const screenSize = Dimensions.get('screen');

function phone(size: { width: number; height: number; scale: number }, fontScale: number) {
  const metrics = { ...size, fontScale };
  Dimensions.set({ window: metrics, screen: metrics });
}

let errors: jest.SpyInstance;
beforeEach(() => {
  errors = jest.spyOn(console, 'error');
});
afterEach(() => {
  expect(errors).not.toHaveBeenCalled();
  jest.restoreAllMocks();
  Dimensions.set({ window, screen: screenSize });
});

for (const [name, size] of Object.entries(phones)) {
  for (const scale of [1, 2, 3]) {
    describe(`${name} at text size ${scale}x`, () => {
      beforeEach(() => phone(size, scale));

      it('Today with its classes, a class on the map, and its directions', async () => {
        const r = rig();
        await openApp(r);
        await tapText('Directions');
        expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();
        expect(screen.getByRole('header', { name: 'Directions' })).toBeOnTheScreen();
        await tapText('Schedule');
        await tapLabel('Show XYZ 10 Lecture on the map');
        expect(screen.getByRole('tab', { name: 'Map', selected: true })).toBeOnTheScreen();
      });

      it('the paste and add-a-class dialogs', async () => {
        await openApp(rig(), 'week');
        await addBy('Paste from MyUCSC');
        expect(screen.getByRole('header', { name: 'Paste from MyUCSC' })).toBeOnTheScreen();
        await tapText('Cancel');
        expect(screen.queryByRole('header', { name: 'Paste from MyUCSC' })).toBeNull();

        await addBy('Add a class');
        expect(screen.getByLabelText('Course')).toBeOnTheScreen();
      });

      it('each tab, and a schedule by week and by day', async () => {
        await openApp(rig());
        for (const label of ['Map', 'Settings', 'Schedule']) {
          await goToTab(label);
          expect(screen.getByRole('tab', { name: label, selected: true })).toBeOnTheScreen();
        }
        await tapText('Week');
        expect(screen.getByRole('header', { name: 'Monday' })).toBeOnTheScreen();
        await tapText('Day');
        expect(screen.getByRole('header', { name: 'Today' })).toBeOnTheScreen();
      });
    });
  }
}

const styleOf = (style: unknown) => StyleSheet.flatten(style as ViewStyle) ?? {};

function ancestor(node: TestInstance, found: (n: TestInstance) => boolean): TestInstance {
  let at: TestInstance | null = node;
  while (at !== null && !found(at)) at = at.parent;
  if (at === null) throw new Error('no such ancestor');
  return at;
}

it('the last schedule and settings rows scroll clear of the tab bar', async () => {
  phone(phones['an iPhone SE'], 2);
  await openApp(rig(), 'week');
  for (const [label, lastRow] of [
    ['Schedule', () => screen.getByLabelText('Remove Fall 2026')],
    ['Settings', () => screen.getByText(/Not affiliated with/)],
  ] as const) {
    await goToTab(label);
    const list = ancestor(lastRow(), (n) => n.type === 'RCTScrollView');
    const bar = ancestor(screen.getByRole('tab', { name: 'Map' }), (n) => typeof styleOf(n.props.style).bottom === 'number');
    const barTop = (styleOf(bar.props.style).bottom as number) + tabBarHeight;
    expect(styleOf(list.props.contentContainerStyle).paddingBottom).toBeGreaterThanOrEqual(barTop);
  }
});

it('a message that waits for Undo leaves the search field of the Map page free', async () => {
  phone(phones['an iPhone 17'], 1);
  await openApp(rig());
  await tapLabel('More for XYZ 10 Lecture');
  await tapText('Skip this day');
  await goToTab('Map');
  const message = ancestor(screen.getByText(/^Skipped XYZ 10 Lecture/), (n) => typeof styleOf(n.props.style).bottom === 'number');
  const { bottom, heights } = panelLayout({ ...phones['an iPhone 17'], fontScale: 1 }, { top: 0, right: 0, bottom: 0, left: 0 }, 0);
  expect(screen.getByLabelText('Panel height').props.accessibilityValue).toEqual({ text: 'Low' });
  expect(styleOf(message.props.style).bottom).toBeGreaterThan(bottom + heights.peek);
});

describe('Today for a screen reader', () => {
  it('the buttons say what they do and for which class', async () => {
    await openApp(rig());
    expect(screen.getAllByText('Next')).toHaveLength(1);
    expect(screen.getByLabelText('Show XYZ 10 Lecture on the map')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Directions' })).toBeOnTheScreen();
  });
});
