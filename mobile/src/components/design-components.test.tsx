import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useState, type ReactElement } from 'react';
import { AccessibilityInfo, Dimensions, Platform, StyleSheet, View, type ViewStyle } from 'react-native';

import { FilledButton } from '@/components/buttons';
import {
  GlassButton,
  GlassIconButton,
  GlassSearchField,
  ModeSelector,
  SideBySide,
  sideBySideLayout,
  TwoUp,
} from '@/components/controls';
import { OutlinedField } from '@/components/fields';
import { GlassSurface } from '@/components/glass';
import { ClassCard, ListRow, StatusBanner, StatusChip, WakingCard } from '@/components/surfaces';
import { GlassTabBar } from '@/components/tab-bar';
import { Text } from '@/components/text';
import {
  deviceAccessibility,
  GlassProvider,
  osSupportsGlass,
  type AccessibilityEnvironment,
  type GlassSettings,
} from '@/theme/accessibility';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));

const colorScheme = jest.requireMock<{ default: jest.Mock }>('react-native/Libraries/Utilities/useColorScheme').default;

class FakeAccessibility implements AccessibilityEnvironment {
  onChange: ((change: Partial<GlassSettings>) => void) | null = null;

  constructor(private readonly now: GlassSettings = { reduceTransparency: false, increaseContrast: false }) {}

  current = async () => this.now;

  listen(onChange: (change: Partial<GlassSettings>) => void) {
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
    <GlassProvider supported={platformGlass && look !== 'solid'} environment={accessibility ?? new FakeAccessibility()}>
      <View style={{ backgroundColor: look === 'dark' ? '#2B4033' : '#CFE3B9', padding: 16 }}>{child}</View>
    </GlassProvider>,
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
    const fake = new FakeAccessibility({ reduceTransparency: true, increaseContrast: false });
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

  it('Increase Contrast turns glass into solid', async () => {
    await pumpLook(
      <GlassSurface>
        <Text>x</Text>
      </GlassSurface>,
      { accessibility: new FakeAccessibility({ reduceTransparency: false, increaseContrast: true }) },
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
    expect(await deviceAccessibility.current()).toEqual({ reduceTransparency: true, increaseContrast: false });
    jest.spyOn(AccessibilityInfo, 'isReduceTransparencyEnabled').mockRejectedValue(new Error('no module'));
    jest.spyOn(AccessibilityInfo, 'isDarkerSystemColorsEnabled').mockRejectedValue(new Error('no module'));
    expect(await deviceAccessibility.current()).toEqual({ reduceTransparency: false, increaseContrast: false });
  });

  it('a change pushed from the phone reaches the listener', () => {
    const handlers = new Map<string, (on: boolean) => void>();
    jest.spyOn(AccessibilityInfo, 'addEventListener').mockImplementation(((name: string, handler: (on: boolean) => void) => {
      handlers.set(name, handler);
      return { remove: () => handlers.delete(name) };
    }) as never);
    const seen: Partial<GlassSettings>[] = [];
    const stop = deviceAccessibility.listen((change) => seen.push(change));
    handlers.get('reduceTransparencyChanged')!(true);
    handlers.get('darkerSystemColorsChanged')!(true);
    expect(seen).toEqual([{ reduceTransparency: true }, { increaseContrast: true }]);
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

  it('GlassButton: label, tap, 50 pt high, default and prominent', async () => {
    let taps = 0;
    await pumpLook(
      <View>
        <GlassButton label="Show route" icon="directions_walk" onPress={() => taps++} />
        <GlassButton label="Get to campus with Transit" icon="directions_bus_outlined" prominent expand onPress={() => (taps += 10)} />
        <GlassButton label="Off" onPress={null} />
      </View>,
      { look },
    );
    for (const label of ['Show route', 'Get to campus with Transit']) {
      const button = screen.getByRole('button', { name: label });
      expect(styleOf(button.props.style).minHeight).toBeGreaterThanOrEqual(50);
    }
    await fireEvent.press(screen.getByText('Show route'));
    await fireEvent.press(screen.getByText('Get to campus with Transit'));
    expect(taps).toBe(11);
    expect(screen.getByRole('button', { name: 'Off' })).toBeDisabled();
  });

  it('GlassIconButton: tooltip, at least 44 pt, tap', async () => {
    let taps = 0;
    await pumpLook(<GlassIconButton icon="location_on" tooltip="Locate me" onPress={() => taps++} />, { look });
    const button = screen.getByRole('button', { name: 'Locate me' });
    const surface = screen.container.queryAll((n) => styleOf(n.props.style).width === 50 && styleOf(n.props.style).height === 50);
    expect(surface.length).toBeGreaterThan(0);
    await fireEvent.press(button);
    expect(taps).toBe(1);
    await fireEvent(button, 'longPress');
    expect(screen.getByText('Locate me', { includeHiddenElements: true })).toBeTruthy();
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
    const field = screen.container.queryAll((n) => styleOf(n.props.style).minHeight === 50);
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

  it('ModeSelector: four segments, the selected one is announced, each at least 44 pt', async () => {
    let picked: string | null = null;
    await pumpLook(
      <ModeSelector
        options={[
          { value: 'walk', label: 'Walk', icon: 'directions_walk' },
          { value: 'bike', label: 'Bike', icon: 'directions_walk' },
          { value: 'drive', label: 'Drive', icon: 'directions_bus_outlined' },
          { value: 'transit', label: 'Transit', icon: 'directions_bus_outlined' },
        ]}
        selected="bike"
        onSelected={(v) => (picked = v)}
      />,
      { look },
    );
    expect(screen.getByRole('button', { name: 'Bike' })).toBeSelected();
    expect(screen.getByRole('button', { name: 'Walk' })).not.toBeSelected();
    expect(styleOf(screen.getByRole('button', { name: 'Walk' }).props.style).minHeight).toBeGreaterThanOrEqual(44);
    await fireEvent.press(screen.getByText('Transit'));
    expect(picked).toBe('transit');
  });

  it('GlassTabBar: tabs keep their semantics and one blur', async () => {
    let selected = 0;
    function Bar() {
      const [index, setIndex] = useState(0);
      return (
        <GlassTabBar
          selectedIndex={index}
          onSelected={(i) => {
            selected = i;
            setIndex(i);
          }}
          destinations={[
            { label: 'Map', icon: 'map_outlined', selectedIcon: 'map' },
            { label: 'Today', icon: 'today_outlined', selectedIcon: 'today' },
            { label: 'Schedule', icon: 'calendar_month_outlined', selectedIcon: 'calendar_month' },
            { label: 'Settings', icon: 'settings_outlined', selectedIcon: 'settings' },
          ]}
        />
      );
    }
    await pumpLook(<Bar />, { look });
    expect(screen.getAllByRole('tab')).toHaveLength(4);
    expect(screen.getByRole('tab', { name: 'Map' })).toBeSelected();
    expect(blurs()).toBe(glass ? 1 : 0);
    await fireEvent.press(screen.getByText('Today'));
    expect(selected).toBe(1);
    expect(screen.getByRole('tab', { name: 'Today' })).toBeSelected();
    expect(screen.getByTestId('icon-today').props.pointerEvents).toBe('none');
  });

  it('StatusChip always says a word', async () => {
    await pumpLook(
      <View>
        <StatusChip status="ok" />
        <StatusChip status="tight" />
        <StatusChip status="late" />
        <StatusChip status="unknown" />
      </View>,
      { look },
    );
    for (const word of ['OK', 'Tight', 'Late', '?']) expect(screen.getByText(word)).toBeOnTheScreen();
  });

  it('ClassCard in each role, with arrival, flag, trailing and action', async () => {
    await pumpLook(
      <View>
        <ClassCard
          role="next"
          time="3:45 to 4:50 PM"
          title="CSE 12 Lecture"
          room="Kresge Acad 3201 · Kresge College Academic Building"
          arrival="Be at Rachel Carson College bus stop by 3:21 PM"
          arrivalIcon="directions_bus_outlined"
          trailing={<Text>trailing</Text>}
          action={<FilledButton label="Get to campus with Transit" onPress={() => {}} />}
        />
        <ClassCard role="now" time="2:00 to 3:05 PM" title="MATH 19B" room="Thim Lecture 003" />
        <ClassCard role="later" time="5:20 to 6:25 PM" title="PHYS 6A" room="Soc Sci 2 075" flag="We can't find this room on the campus map." />
      </View>,
      { look },
    );
    expect(screen.getByText('Next')).toBeOnTheScreen();
    expect(screen.getByText('Now')).toBeOnTheScreen();
    expect(screen.getByText("We can't find this room on the campus map.")).toBeOnTheScreen();
    expect(screen.getByText('Get to campus with Transit')).toBeOnTheScreen();
    expect(screen.getByText('Be at Rachel Carson College bus stop by 3:21 PM')).toBeOnTheScreen();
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

  it('WakingCard: solid on a list, glass over a map', async () => {
    await pumpLook(
      <View>
        <WakingCard />
        <WakingCard glass />
      </View>,
      { look },
    );
    expect(screen.getAllByText('Waking the server')).toHaveLength(2);
    expect(screen.getAllByTestId('linear-progress')).toHaveLength(2);
    expect(blurs()).toBe(glass ? 1 : 0);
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
    expect(screen.getAllByTestId('icon-warning_amber_rounded', { includeHiddenElements: true })).toHaveLength(1);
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
