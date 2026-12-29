import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ReactElement } from 'react';
import { AccessibilityInfo, Dimensions, Platform, StyleSheet, View, type TextStyle, type ViewStyle } from 'react-native';
import type { TestInstance } from 'test-renderer';

import { StatusBanner } from '@/components/banner';
import { FilledButton, OutlinedButton, TextButton } from '@/components/buttons';
import { GlassIconButton, GlassSearchField, SegmentedControl, SideBySide, sideBySideLayout, TwoUp } from '@/components/controls';
import { OutlinedField } from '@/components/fields';
import { GlassSurface } from '@/components/glass';
import { ListRow, SwitchRow } from '@/components/rows';
import { ClassCard, ClassLine, StatusPill } from '@/components/surfaces';
import { TabBar } from '@/components/tab-bar';
import { Text } from '@/components/text';
import {
  deviceAccessibility,
  LookProvider,
  osSupportsGlass,
  usePhoneLook,
  type AccessibilityEnvironment,
  type LookSettings,
} from '@/theme/accessibility';
import { darkColors, lightColors } from '@/theme/colors';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));

const colorScheme = jest.requireMock<{ default: jest.Mock }>('react-native/Libraries/Utilities/useColorScheme').default;

class FakeAccessibility implements AccessibilityEnvironment {
  onChange: ((change: Partial<LookSettings>) => void) | null = null;

  constructor(private readonly now: LookSettings = { reduceTransparency: false, increaseContrast: false, reduceMotion: false }) {}

  current = async () => this.now;

  listen(onChange: (change: Partial<LookSettings>) => void) {
    this.onChange = onChange;
    return () => {
      this.onChange = null;
    };
  }
}

type Look = 'light' | 'dark' | 'large' | 'solid';
const looks: Look[] = ['light', 'dark', 'large', 'solid'];

async function pumpLook(
  child: ReactElement,
  { look = 'light', accessibility, platformGlass = true }: { look?: Look; accessibility?: FakeAccessibility; platformGlass?: boolean } = {},
) {
  colorScheme.mockReturnValue(look === 'dark' ? 'dark' : 'light');
  const window = Dimensions.get('window');
  Dimensions.set({ window: { ...window, fontScale: look === 'large' ? 3 : 1 }, screen: Dimensions.get('screen') });
  await render(
    <LookProvider supported={platformGlass && look !== 'solid'} environment={accessibility ?? new FakeAccessibility()}>
      <View style={{ backgroundColor: look === 'dark' ? '#2B4033' : '#CFE3B9', padding: 16 }}>{child}</View>
    </LookProvider>,
  );
}

const blurs = () => screen.container.queryAll((n) => n.type === 'ViewManagerAdapter_ExpoBlur').length;
const styleOf = (style: unknown) => StyleSheet.flatten(style as ViewStyle) ?? {};

afterEach(() => {
  jest.restoreAllMocks();
  colorScheme.mockReturnValue('light');
});

describe('the glass or solid decision', () => {
  it('iOS 26 and later draw glass; older iOS and other platforms do not', () => {
    expect(osSupportsGlass('ios', 'Version 27.0 (Build 24A5)')).toBe(true);
    expect(osSupportsGlass('ios', 'Version 26.1 (Build 23B)')).toBe(true);
    expect(osSupportsGlass('ios', 'Version 18.4 (Build 22E)')).toBe(false);
    expect(osSupportsGlass('ios', 'unreadable')).toBe(false);
    expect(osSupportsGlass('android', 'Version 30')).toBe(false);
    expect(osSupportsGlass('ios', '26.2')).toBe(true);
    expect(osSupportsGlass('android', 36)).toBe(false);
  });

  it('Reduce Transparency, read from the phone, turns glass into solid and back', async () => {
    const fake = new FakeAccessibility({ reduceTransparency: true, increaseContrast: false, reduceMotion: false });
    await pumpLook(
      <GlassSurface>
        <Text>x</Text>
      </GlassSurface>,
      { accessibility: fake },
    );
    expect(blurs()).toBe(0);
    await act(() => fake.onChange!({ reduceTransparency: false }));
    expect(blurs()).toBe(1);
    await act(() => fake.onChange!({ reduceTransparency: true }));
    expect(blurs()).toBe(0);
  });

  it('a change before the first read ends wins over that read, each setting on its own', async () => {
    const read = Promise.withResolvers<LookSettings>();
    const fake = new FakeAccessibility();
    fake.current = () => read.promise;
    const seen = jest.fn();
    function Look() {
      const { glass, still } = usePhoneLook();
      seen({ glass, still });
      return null;
    }
    await pumpLook(<Look />, { accessibility: fake });
    await act(() => fake.onChange!({ reduceMotion: true }));
    expect(seen).toHaveBeenLastCalledWith({ glass: true, still: true });
    await act(async () => read.resolve({ reduceTransparency: true, increaseContrast: false, reduceMotion: false }));
    expect(seen).toHaveBeenLastCalledWith({ glass: false, still: true });
    await act(() => fake.onChange!({ reduceMotion: false }));
    expect(seen).toHaveBeenLastCalledWith({ glass: false, still: false });
  });

  it('Increase Contrast turns glass into solid', async () => {
    await pumpLook(
      <GlassSurface>
        <Text>x</Text>
      </GlassSurface>,
      { accessibility: new FakeAccessibility({ reduceTransparency: false, increaseContrast: true, reduceMotion: false }) },
    );
    expect(blurs()).toBe(0);
  });

  it('a platform without glass draws solid', async () => {
    await pumpLook(
      <GlassSurface>
        <Text>x</Text>
      </GlassSurface>,
      { platformGlass: false },
    );
    expect(blurs()).toBe(0);
  });

  it('glass is never stacked: inside glass a surface does not blur again', async () => {
    await pumpLook(
      <GlassSurface>
        <GlassSurface>
          <GlassSurface strong>
            <Text>deep</Text>
          </GlassSurface>
        </GlassSurface>
      </GlassSurface>,
    );
    expect(blurs()).toBe(1);
    expect(screen.getByText('deep')).toBeOnTheScreen();
  });

  it('the phone answers, and a setting that cannot be read is off', async () => {
    jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockResolvedValue(true);
    jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockResolvedValue(false);
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    expect(await deviceAccessibility.current()).toEqual({ reduceTransparency: true, increaseContrast: false, reduceMotion: true });
    jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockRejectedValue(new Error('no module'));
    jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockRejectedValue(new Error('no module'));
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockRejectedValue(new Error('no module'));
    expect(await deviceAccessibility.current()).toEqual({ reduceTransparency: false, increaseContrast: false, reduceMotion: false });
  });

  it('Android draws no glass, so only Reduce Motion counts there', async () => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(true);
    expect(await deviceAccessibility.current()).toEqual({ reduceTransparency: false, increaseContrast: false, reduceMotion: true });
    os.restore();
  });

  it('a change pushed from the phone reaches the listener', () => {
    const handlers = new Map<string, (on: boolean) => void>();
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((name: string, handler: (on: boolean) => void) => {
      handlers.set(name, handler);
      return { remove: () => handlers.delete(name) };
    }) as never);
    const seen: Partial<LookSettings>[] = [];
    const stop = deviceAccessibility.listen((change) => seen.push(change));
    handlers.get('reduceTransparencyChanged')!(true);
    handlers.get('darkerSystemColorsChanged')!(true);
    handlers.get('reduceMotionChanged')!(true);
    expect(seen).toEqual([{ reduceTransparency: true }, { increaseContrast: true }, { reduceMotion: true }]);
    stop();
    expect(handlers.size).toBe(0);
  });
});

describe.each(looks)('components in %s', (look) => {
  const glass = look !== 'solid';

  it('GlassSurface keeps its shape and content', async () => {
    await pumpLook(
      <View style={{ width: 200, height: 80 }}>
        <GlassSurface strong>
          <Text>Card</Text>
        </GlassSurface>
      </View>,
      { look },
    );
    expect(screen.getByText('Card')).toBeOnTheScreen();
    expect(blurs()).toBe(glass ? 1 : 0);
  });

  it('buttons: primary, secondary and quiet, each at least 44 pt high, and one that is off', async () => {
    let taps = 0;
    await pumpLook(
      <View>
        <FilledButton label="Walk there" icon="walk" onPress={() => taps++} />
        <OutlinedButton label="Bus" icon="transit" onPress={() => (taps += 10)} />
        <TextButton label="Cancel" onPress={() => (taps += 100)} />
        <FilledButton label="Main, off" onPress={null} />
        <OutlinedButton label="Second, off" onPress={null} />
        <TextButton label="Quiet, off" onPress={null} />
      </View>,
      { look },
    );
    const c = look === 'dark' ? darkColors : lightColors;
    for (const label of ['Walk there', 'Bus', 'Cancel']) {
      expect(styleOf(screen.getByRole('button', { name: label }).props.style).minHeight).toBeGreaterThanOrEqual(44);
      await fireEvent.press(screen.getByText(label));
    }
    expect(taps).toBe(111);
    expect(screen.getByText('Walk there')).toHaveStyle({ color: c.accentOnFill });
    expect(screen.getByRole('button', { name: 'Bus' })).toHaveStyle({ backgroundColor: c.fill, outlineColor: c.separator });
    const face = (name: string) => {
      const { backgroundColor, backgroundImage, outlineColor } = styleOf(screen.getByRole('button', { name }).props.style);
      return { backgroundColor, backgroundImage, outlineColor, ink: styleOf(screen.getByText(name).props.style as TextStyle) };
    };
    const working = ['Walk there', 'Bus', 'Cancel'].map(face);
    for (const name of ['Main, off', 'Second, off', 'Quiet, off']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
      expect(face(name)).toMatchObject({ backgroundColor: c.fillOff, backgroundImage: undefined, outlineColor: undefined, ink: { color: c.labelSecondary } });
      for (const works of working) expect(works).not.toMatchObject({ ink: { color: c.labelSecondary } });
      for (let at: TestInstance | null = screen.getByText(name); at !== null; at = at.parent) expect(styleOf(at.props.style).opacity ?? 1).toBe(1);
    }
  });

  it('GlassIconButton: tooltip, at least 44 pt, tap', async () => {
    let taps = 0;
    await pumpLook(<GlassIconButton icon="pin" tooltip="Locate me" onPress={() => taps++} />, { look });
    const button = screen.getByRole('button', { name: 'Locate me' });
    const surface = screen.container.queryAll((n) => styleOf(n.props.style).width === 44 && styleOf(n.props.style).height === 44);
    expect(surface.length).toBeGreaterThan(0);
    await fireEvent.press(button);
    expect(taps).toBe(1);
    await fireEvent(button, 'longPress');
    expect(screen.getByText('Locate me', { includeHiddenElements: true })).toBeTruthy();
  });

  it('GlassIconButton that is off has a quiet icon without a line, and strong words in its tooltip', async () => {
    const button = (onPress: (() => void) | null) => <GlassIconButton icon="week" tooltip="Week" onPress={onPress} />;
    const { rerender } = await render(button(() => {}));
    await fireEvent(screen.getByRole('button', { name: 'Week' }), 'longPress');
    await rerender(button(null));
    expect(screen.getByRole('button', { name: 'Week' })).toBeDisabled();
    const icon = screen.getByTestId('icon-week', { includeHiddenElements: true });
    for (const from of [icon, screen.getByText('Week', { includeHiddenElements: true })]) {
      for (let at: TestInstance | null = from; at !== null; at = at.parent) expect(styleOf(at.props.style).opacity ?? 1).toBe(1);
    }
    expect(screen.container.queryAll((n) => styleOf(n.props.style).width === 44)[0]).toHaveStyle({ backgroundColor: lightColors.fillOff, outlineWidth: 0 });
  });

  it('GlassSearchField: hint, typing, clear', async () => {
    const typed: string[] = [];
    let cleared = 0;
    function Field() {
      const [text, setText] = useState('');
      return (
        <GlassSearchField
          value={text}
          onChangeText={(t) => {
            typed.push(t);
            setText(t);
          }}
          onClear={() => {
            cleared++;
            setText('');
          }}
        />
      );
    }
    await pumpLook(<Field />, { look });
    expect(screen.getByPlaceholderText('Search a room or building')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Clear search' })).toBeNull();
    await fireEvent.changeText(screen.getByPlaceholderText('Search a room or building'), 'BE 152');
    expect(typed).toEqual(['BE 152']);
    const field = screen.container.queryAll((n) => styleOf(n.props.style).minHeight === 52);
    expect(field.length).toBeGreaterThan(0);
    await fireEvent.press(screen.getByRole('button', { name: 'Clear search' }));
    expect(cleared).toBe(1);
  });

  it.each([
    ['search', <GlassSearchField key="search" value="" onChangeText={() => {}} onClear={() => {}} />],
    ['form', <OutlinedField key="form" label="Course" value="" onChangeText={() => {}} />],
  ])('a one-line %s field names no line height, which Android would read as 0', async (_, field) => {
    await pumpLook(field, { look });
    const input = screen.getByDisplayValue('');
    expect(Object.keys(StyleSheet.flatten(input.props.style))).not.toContain('lineHeight');
  });

  it.each([
    ['search', <GlassSearchField key="search" value="Kresge College Academic Building" onChangeText={() => {}} onClear={() => {}} />],
    ['form', <OutlinedField key="form" label="Room" value="Kresge College Academic Building" onChangeText={() => {}} />],
  ])('android: a %s field without focus shows the start of its text', async (_, field) => {
    const os = jest.replaceProperty(Platform, 'OS', 'android');
    await pumpLook(field, { look });
    const input = () => screen.getByDisplayValue('Kresge College Academic Building');
    expect(input().props.selection).toEqual({ start: 0, end: 0 });
    await fireEvent(input(), 'focus');
    expect(input().props.selection).toBeUndefined();
    await fireEvent(input(), 'blur');
    expect(input().props.selection).toEqual({ start: 0, end: 0 });
    os.restore();
  });

  it('SegmentedControl: the chosen segment is announced and has the thumb, each at least 44 pt', async () => {
    let picked: string | null = null;
    await pumpLook(
      <SegmentedControl
        options={[
          { value: 'walk', label: 'Walk' },
          { value: 'bus', label: 'Bus' },
        ]}
        selected="bus"
        onSelected={(v) => (picked = v)}
      />,
      { look },
    );
    expect(screen.getByRole('button', { name: 'Bus' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Walk' })).not.toBeSelected();
    expect(styleOf(screen.getByRole('button', { name: 'Walk' }).props.style).minHeight).toBeGreaterThanOrEqual(44);
    const control = screen.getByRole('button', { name: 'Bus' }).parent!;
    await fireEvent(control, 'layout', { nativeEvent: { layout: { width: 304 } } });
    expect(control.children[0]).toHaveStyle({ width: 150, transform: [{ translateX: 150 }], outlineColor: (look === 'dark' ? darkColors : lightColors).accentLine });
    await fireEvent.press(screen.getByText('Walk'));
    expect(picked).toBe('walk');
  });

  it('TabBar: tabs keep their semantics, and the chosen one has the accent', async () => {
    const c = look === 'dark' ? darkColors : lightColors;
    let selected = 0;
    function Bar() {
      const [index, setIndex] = useState(0);
      return (
        <TabBar
          selectedIndex={index}
          onSelected={(i) => {
            selected = i;
            setIndex(i);
          }}
          destinations={[
            { label: 'Map', icon: 'map' },
            { label: 'Today', icon: 'today' },
            { label: 'Schedule', icon: 'calendar' },
            { label: 'Settings', icon: 'settings' },
          ]}
        />
      );
    }
    await pumpLook(<Bar />, { look });
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(screen.getByRole('tab', { name: 'Map' })).toBeSelected();
    await fireEvent.press(screen.getByText('Today'));
    expect(selected).toBe(1);
    expect(screen.getByRole('tab', { name: 'Today' })).toBeSelected();
    expect(screen.getByTestId('icon-today').parent).toHaveStyle({ backgroundColor: c.accentTint });
    expect(screen.getByTestId('icon-map').parent).not.toHaveStyle({ backgroundColor: c.accentTint });
    expect(screen.getByTestId('icon-today').props.pointerEvents).toBe('none');
  });

  it('StatusPill says a word beside its dot', async () => {
    await pumpLook(
      <View>
        <StatusPill label="Next" />
        <StatusPill label="Late" tone="danger" />
      </View>,
      { look },
    );
    for (const word of ['Next', 'Late']) expect(screen.getByText(word)).toBeOnTheScreen();
  });

  it('ClassCard in each role, with its room, flag, trailing and action', async () => {
    const opened = jest.fn();
    await pumpLook(
      <View>
        <ClassCard role="past" start="9:00 AM" end="9:50 AM" title="ART 20" room={{ text: 'Online' }} />
        <ClassCard
          role="next"
          start="3:45 PM"
          end="4:50 PM"
          title="CSE 12 Lecture"
          room={{ text: 'Kresge College Academic Building 3201', icon: 'door', label: 'Show CSE 12 on the map', spoken: 'Kresge Acad 3201', onPress: opened }}
          trailing={<Text>trailing</Text>}
          action={<FilledButton label="Walk there" onPress={() => {}} />}
        />
        <ClassCard role="now" start="2:00 PM" end="3:05 PM" title="MATH 19B" room={{ text: 'Thim Lecture 003' }} />
        <ClassCard role="later" start="5:20 PM" end="6:25 PM" title="PHYS 6A" room={{ text: 'Soc Sci 2 075' }} flag="We can't find this room on the campus map." />
      </View>,
      { look },
    );
    for (const text of ['Next', 'Now', 'trailing', 'Walk there', 'Online', "We can't find this room on the campus map."]) {
      expect(screen.getByText(text)).toBeOnTheScreen();
    }
    expect(screen.getByLabelText('3:45 PM–4:50 PM')).toBeOnTheScreen();
    const room = screen.getByRole('button', { name: 'Show CSE 12 on the map' });
    expect(room).toHaveAccessibilityValue({ text: 'Kresge Acad 3201' });
    await fireEvent.press(room);
    expect(opened).toHaveBeenCalledTimes(1);
  });

  it('ClassLine has strong text only while a finger is on it', async () => {
    const line = (pressed: boolean) => <ClassLine when="9:20 AM" title="CSE 12 Lecture" lines={['Thim Lecture 003']} pressed={pressed} />;
    const colors = () => ['9:20 AM', 'Thim Lecture 003'].map((text) => StyleSheet.flatten<TextStyle>(screen.getByText(text).props.style)!.color);
    const { rerender } = await render(line(false));
    expect(new Set(colors())).toEqual(new Set([lightColors.labelSecondary]));
    await rerender(line(true));
    expect(new Set(colors())).toEqual(new Set([lightColors.labelPrimary]));
  });

  it('StatusBanner: offline with a button, stale, updating with progress', async () => {
    let again = 0;
    await pumpLook(
      <View>
        <StatusBanner
          kind="offline"
          title="Offline"
          body="Can't reach the server, so this is worked out on your phone."
          actionLabel="Try again"
          onAction={() => again++}
        />
        <StatusBanner kind="stale" title="Saved walk times" body="These walk times are over a week old." />
        <StatusBanner kind="updating" title="Updating" body="Showing what is saved on this phone while the server answers." />
      </View>,
      { look },
    );
    await fireEvent.press(screen.getByText('Try again'));
    expect(again).toBe(1);
    expect(screen.getAllByTestId('linear-progress')).toHaveLength(1);
  });

  it('a field has the line of the accent while it is in use', async () => {
    const c = look === 'dark' ? darkColors : lightColors;
    await pumpLook(<OutlinedField label="Room" value="" onChangeText={() => {}} />, { look });
    const input = screen.getByLabelText('Room');
    expect(input.parent).toHaveStyle({ outlineColor: c.separator });
    await fireEvent(input, 'focus');
    expect(input.parent).toHaveStyle({ outlineColor: c.accentLine });
    await fireEvent(input, 'blur');
    expect(input.parent).toHaveStyle({ outlineColor: c.separator });
    await pumpLook(<OutlinedField label="Room" value="" onChangeText={() => {}} invalid />, { look });
    expect(screen.getByLabelText('Room').parent).toHaveStyle({ outlineColor: c.danger });
  });

  it('SwitchRow: the whole row changes it, and a screen reader hears its state', async () => {
    const c = look === 'dark' ? darkColors : lightColors;
    let on = false;
    const row = () => <SwitchRow title="Class reminders" value={on} onValueChange={(next) => (on = next)} />;
    await pumpLook(row(), { look });
    expect(screen.getByRole('switch', { name: 'Class reminders' })).not.toBeChecked();
    await fireEvent.press(screen.getByText('Class reminders'));
    expect(on).toBe(true);
    await pumpLook(row(), { look });
    expect(screen.getByRole('switch', { name: 'Class reminders' })).toBeChecked();
    expect(screen.getByRole('switch').children[1]).toHaveStyle({ backgroundColor: c.accentFill });
  });

  it('ListRow: title, subtitle, flagged warning, tap', async () => {
    let taps = 0;
    await pumpLook(
      <View>
        <ListRow title="Jack Baskin Engineering 152" subtitle="Floor 1" onPress={() => taps++} />
        <ListRow title="Jack Baskin Engineering 156" subtitle="Not on the building's room list" flagged />
      </View>,
      { look },
    );
    expect(screen.getAllByTestId('icon-warn', { includeHiddenElements: true })).toHaveLength(1);
    await fireEvent.press(screen.getByText('Jack Baskin Engineering 152'));
    expect(taps).toBe(1);
    expect(styleOf(screen.getByRole('button', { name: /Jack Baskin Engineering 152/ }).props.style).minHeight).toBeGreaterThanOrEqual(56);
  });
});

it.each([
  ['a filled search field', <GlassSearchField key="field" value="Kresge" onChangeText={() => {}} onClear={() => {}} />, () => screen.getByDisplayValue('Kresge')],
  ['a pair that leaves its column', <TwoUp key="pair" first={<Text>Starts</Text>} second={<Text>Ends</Text>} />, () => screen.getByText('Ends')],
])('%s is new after a change of the text size', async (_, child, find) => {
  await pumpLook(child, { look: 'large' });
  const before = find();
  const window = Dimensions.get('window');
  await act(() => Dimensions.set({ window: { ...window, fontScale: 1 }, screen: Dimensions.get('screen') }));
  expect(before).not.toBeOnTheScreen();
  expect(find()).toBeOnTheScreen();
});

describe('two buttons side by side', () => {
  const walk = { width: 100, height: 50 };
  const bus = { width: 80, height: 40 };

  it('the first takes the room the second leaves', () => {
    const at = sideBySideLayout(300, walk, bus, 8);
    expect(at.primary).toEqual({ left: 0, top: 0, width: 212, height: 50 });
    expect(at.secondary).toEqual({ left: 220, top: 5, width: 80, height: 40 });
  });

  it('when both would not fit on one line, they stack at full width', () => {
    const at = sideBySideLayout(150, walk, bus, 8);
    expect(at.primary).toEqual({ left: 0, top: 0, width: 150, height: 50 });
    expect(at.secondary).toEqual({ left: 0, top: 58, width: 150, height: 40 });
  });

  it('right to left puts the second on the left', () => {
    const at = sideBySideLayout(300, walk, bus, 8, true);
    expect(at.primary).toEqual({ left: 88, top: 0, width: 212, height: 50 });
    expect(at.secondary).toEqual({ left: 0, top: 5, width: 80, height: 40 });
  });

  it('the component lays them on one line or stacks them from the measured widths', async () => {
    await render(<SideBySide primary={<Text>Walk there</Text>} secondary={<Text>Bus</Text>} />);
    const layout = (width: number) => ({ nativeEvent: { layout: { x: 0, y: 0, width, height: 50 } } });
    const measure = screen.getByTestId('side-by-side-measure', { includeHiddenElements: true });
    const [first, second] = measure.children.filter((c) => typeof c !== 'string');
    await fireEvent(first!, 'layout', layout(100));
    await fireEvent(second!, 'layout', layout(80));
    await fireEvent(screen.root!, 'layout', layout(300));
    expect(styleOf(screen.getByTestId('side-by-side').props.style).flexDirection).toBe('row');
    await fireEvent(screen.root!, 'layout', layout(150));
    expect(styleOf(screen.getByTestId('side-by-side').props.style).flexDirection).toBeUndefined();
    expect(screen.getAllByText('Walk there')).toHaveLength(1);
  });
});
