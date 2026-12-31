import { fireEvent, screen, within } from 'expo-router/testing-library';
import { StyleSheet, type TextStyle } from 'react-native';

import { addBy, openApp, settle, tapText } from '@/test/app';
import { FakeTransit } from '@/test/fakes';
import { insets, onItsSide, scales, windows } from '@/test/landscape';
import { TestRig } from '@/test/rig';

import { fieldSpace } from './fields';
import { dialogLayout } from './overlay';

afterEach(() => jest.restoreAllMocks());

it('leaves a line and the main action above a landscape keyboard and with large text on a low screen', () => {
  for (const [width, height] of windows) for (const safe of insets) for (const scale of [...scales, 2.5]) {
    for (const keyboard of [0, height === 375 ? 206 : 200]) {
      const row = dialogLayout(width, height - safe.top, keyboard, safe.side, scale);
      if (width < 480 || (!keyboard && height - safe.top >= 160 * Math.min(2, scale))) {
        expect(row).toBeNull();
        continue;
      }
      expect(row!.width + 2 * safe.side).toBeLessThanOrEqual(width);
      expect(row!.width - row!.actions - 32).toBeGreaterThan(180);
      expect(row!.actions).toBeGreaterThanOrEqual(40 + 54 * Math.min(2, scale));
      if (safe.top && (height === 320 || scale > 2)) continue;
      if (height === 320 && scale > 2.5) continue;
      const room = height - safe.top - keyboard - 36;
      expect(room).toBeGreaterThanOrEqual(50);
      const { most, bottom } = fieldSpace(room, scale);
      expect(most).toBeLessThanOrEqual(room);
      expect(most - 16 - bottom).toBeGreaterThanOrEqual(22 * scale);
    }
  }
  expect(dialogLayout(460, 320, 200, 0, 1)).toBeNull();
});

describe.each([[667, 375, 206, 3.571], [568, 320, 200, 2.5]])('%d × %d', (width, height, keyboard, scale) => {
  it.each([
    ['Schedule text', 'Paste from MyUCSC', 'Import'],
    ['Course', 'Add a class', 'Add'],
    ['How to find the room', 'Add a tip', 'Send'],
  ])('keeps %s and both actions in their own scroll views', async (label, open, primary) => {
    const phone = onItsSide(scale, width, height, keyboard);
    try {
      const note = primary === 'Send';
      await openApp(new TestRig({ transit: new FakeTransit() }), note ? 'map' : 'schedule');
      if (note) {
        await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), 'kresge 3201');
        await settle();
        await tapText('Kresge College Academic Building 3201');
      }
      await (note ? tapText(open) : addBy(open));
      const field = screen.getByLabelText(label);
      const text = primary === 'Add' ? 'Kresge 3201' : 'Line\n'.repeat(30) + 'Kresge 3201';
      await fireEvent(field, 'focus');
      await fireEvent.changeText(field, text);
      await phone.type();
      const card = screen.container.queryAll((n) => n.props.accessibilityViewIsModal === true).at(-1)!;
      expect(card).toHaveStyle({ marginTop: 8, marginBottom: 8 });
      const [content, buttons] = card.queryAll((n) => n.type === 'RCTScrollView');
      expect(content!.parent).toHaveStyle({ flexDirection: 'row', padding: 12, paddingBottom: 8 });
      const room = height - keyboard - 36;
      await fireEvent(content!, 'layout', { nativeEvent: { layout: { height: room } } });
      expect(within(content!).getByLabelText(label)).toBe(field);
      expect(field.props.value).toBe(text);
      expect(field.props.disableFullscreenUI).toBe(true);
      const style = StyleSheet.flatten(field.props.style as TextStyle)!;
      const needed = 22 * scale + Number(style.padding) + Number(style.paddingBottom);
      expect(needed).toBeLessThanOrEqual(room);
      if (field.props.multiline) {
        expect(Number(style.maxHeight)).toBeGreaterThanOrEqual(needed);
        expect(Number(style.maxHeight)).toBeLessThanOrEqual(room);
      }
      expect(buttons!.props.keyboardShouldPersistTaps).toBe('handled');
      expect(within(buttons!).getByText(primary)).toBeOnTheScreen();
      expect(within(buttons!).getByText('Cancel')).toBeOnTheScreen();
      expect(buttons!.props.contentContainerStyle).toMatchObject({ flexDirection: 'column-reverse' });
    } finally {
      await phone.upright();
    }
  });
});
