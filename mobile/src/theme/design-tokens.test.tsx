import { render, renderHook, screen } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Platform, StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { FilledButton, IconButton, OutlinedButton, TextButton } from '@/components/buttons';
import { GlassIconButton, GlassSearchField } from '@/components/controls';
import { OutlinedField, SwitchTrack } from '@/components/fields';
import { Text } from '@/components/text';
import { on, parse, ratio, type Rgb } from '@/test/contrast';
import { categoryColors, categoryInk, darkColors, lightColors, secondLine, toneColor, toneWash, withAlpha, type AppColors, type Category, type ColorToken } from '@/theme/colors';
import { elevation, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));

const colorScheme = jest.requireMock<{ default: jest.Mock }>('react-native/Libraries/Utilities/useColorScheme').default;

const web = (file: string) => readFileSync(join(__dirname, '../../../web/src', file), 'utf8');

/** The colors that fill areas of the map. The blur of the glass spreads its thin lines and its labels over them. */
function mapColors(theme: 'LIGHT' | 'DARK'): Rgb[] {
  const block = new RegExp(`const ${theme}: Palette = \\{([^}]*)\\}`).exec(web('map/style.ts'))![1]!;
  const palette = Object.fromEntries([...block.matchAll(/(\w+): '(#[0-9a-f]{6})'/g)].map((m) => [m[1]!, m[2]!]));
  const areas = ['land', 'wood', 'grass', 'park', 'rock', 'water', 'bldg', 'campus', 'roadCasing', 'road', 'main', 'mainCasing'].map((name) => parse(palette[name]!).rgb);
  const hills = ['land', 'wood', 'grass'].flatMap((name) => [palette.hillShadow!, palette.hillHigh!].map((hill) => on(parse(palette[name]!).rgb, hill, 0.3)));
  return [...areas, ...hills];
}

const themes: [string, AppColors, 'LIGHT' | 'DARK'][] = [['light', lightColors, 'LIGHT'], ['dark', darkColors, 'DARK']];

afterEach(() => {
  jest.restoreAllMocks();
  colorScheme.mockReturnValue('light');
});

it('the light scheme carries the light tokens, the dark scheme the dark ones', async () => {
  colorScheme.mockReturnValue('light');
  const light = await renderHook(() => useTheme());
  expect(light.result.current).toEqual({ colors: lightColors, dark: false });
  colorScheme.mockReturnValue('dark');
  const dark = await renderHook(() => useTheme());
  expect(dark.result.current).toEqual({ colors: darkColors, dark: true });
});

describe('the colors are those of the web app', () => {
  const css = web('design/tokens.css');
  const sheet = {
    dark: css.slice(css.indexOf(":root[data-theme='dark']"), css.indexOf(":root[data-theme='light']")),
    light: css.slice(css.indexOf(":root[data-theme='light']"), css.indexOf('@media (prefers-color-scheme: light)')),
  };
  const variables: [string, ColorToken][] = [
    ['text', 'labelPrimary'], ['text-2', 'labelSecondary'], ['text-3', 'labelTertiary'],
    ['fill', 'fill'], ['fill-hover', 'fillHover'], ['fill-press', 'fillPress'], ['divider', 'separator'],
    ['accent-rgb', 'accentFill'], ['on-accent', 'accentOnFill'],
    ['success-rgb', 'success'], ['warning-rgb', 'warning'], ['danger-rgb', 'danger'],
    ['rim-top', 'rimTop'], ['rim-mid', 'rimMid'], ['rim-bottom', 'rimBottom'], ['edge', 'edge'], ['shadow-rgb', 'shadow'],
  ];

  it.each(['light', 'dark'] as const)('%s', (name) => {
    const colors = name === 'light' ? lightColors : darkColors;
    for (const [variable, token] of variables) {
      const value = new RegExp(`--${variable}: (?:rgb\\()?([^;)]+)`).exec(sheet[name])![1]!;
      const [r, g, b, a = 1] = value.split(/[ /]+/).map(Number);
      const mine = parse(colors[token]);
      expect([token, ...mine.rgb]).toEqual([token, r, g, b]);
      expect(mine.a).toBeCloseTo(a, 2);
    }
  });

  it('but the line of the accent is opaque in light, where the web has less than 3:1', () => {
    const strength = Number(/--accent-line: rgb\(var\(--accent-rgb\) \/ ([\d.]+)\)/.exec(css)![1]);
    expect(darkColors.accentLine).toBe(withAlpha(darkColors.accentFill, strength));
    expect(lightColors.accentLine).toBe(lightColors.accentFill);
    expect(ratio(withAlpha(lightColors.accentFill, strength), parse(lightColors.solidBottom).rgb)).toBeLessThan(3);
  });
});

describe.each(themes)('contrast in the %s theme', (theme, c, map) => {
  const solid = [c.solidTop, c.solidBottom, c.bgCanvas].map((color) => parse(color).rgb);
  const glass = mapColors(map).flatMap((back) => [on(on(back, c.glassTop), c.sheen), on(back, c.glassTop), on(back, c.glassBottom)]);
  const page = [...mapColors(map), ...glass].map((back) => on(back, c.scrim));
  const dialog = page.flatMap((back) => [on(back, withAlpha(c.solidTop, 0.9)), on(back, withAlpha(c.solidBottom, 0.94))]);
  const surfaces = [...solid, ...glass, ...dialog];
  const washes = (['accent', 'success', 'warning', 'danger'] as const).map((tone) => toneWash(c, tone).wash);

  it.each([['solid surfaces', solid], ['glass over the worst color of the map', glass]])('text on %s is at least 4.5:1', (_where, backs) => {
    for (const back of backs) {
      for (const layer of [undefined, c.fill, c.accentTint]) {
        const surface = layer === undefined ? back : on(back, layer);
        expect(ratio(c.labelPrimary, surface)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c.labelSecondary, surface)).toBeGreaterThanOrEqual(4.5);
      }
      for (const layer of [c.fillHover, c.fillPress, ...washes]) expect(ratio(c.labelPrimary, on(back, layer))).toBeGreaterThanOrEqual(4.5);
      const thumb = on(on(back, c.fill), c.thumb);
      expect(ratio(c.labelPrimary, thumb)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the second line of a row is at least 4.5:1, also while a finger is on it', () => {
    for (const back of [...solid, ...glass]) {
      for (const row of [back, on(back, c.fill)]) {
        expect(ratio(c[secondLine(false)], row)).toBeGreaterThanOrEqual(4.5);
        for (const press of [c.fill, c.fillHover, c.fillPress]) expect(ratio(c[secondLine(true)], on(row, press))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('text on the accent is at least 4.5:1', () => {
    for (const back of [...solid, ...glass]) {
      expect(ratio(c.accentOnFill, on(back, c.accentFill))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.accentOnFill, on(back, c.accentFillEnd))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the label of a button that is off is at least 4.5:1, also in a card and in a dialog', async () => {
    colorScheme.mockReturnValue(theme);
    await render(
      <>
        <FilledButton label="Main" onPress={null} />
        <OutlinedButton label="Second" onPress={null} />
        <TextButton label="Quiet" onPress={null} />
      </>,
    );
    for (const name of ['Main', 'Second', 'Quiet']) {
      const face = StyleSheet.flatten(screen.getByRole('button', { name }).props.style as ViewStyle)!.backgroundColor as string;
      const ink = StyleSheet.flatten(screen.getByText(name).props.style as TextStyle)!.color as string;
      for (const back of surfaces) {
        for (const under of [back, on(back, c.fill)]) expect(ratio(ink, on(under, face))).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('selected text in a field on Android is at least 4.5:1, and its handles 3:1', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    colorScheme.mockReturnValue(theme);
    await render(
      <>
        <OutlinedField label="Room" value="Form" onChangeText={() => {}} />
        <GlassSearchField value="Search" onChangeText={() => {}} onClear={() => {}} />
      </>,
    );
    for (const text of ['Form', 'Search']) {
      const { selectionColor, selectionHandleColor, cursorColor, style } = screen.getByDisplayValue(text).props;
      const ink = StyleSheet.flatten(style as TextStyle)!.color as string;
      for (const back of surfaces) {
        const field = on(back, c.fill);
        expect(ratio(ink, on(field, selectionColor))).toBeGreaterThanOrEqual(4.5);
        for (const mark of [selectionHandleColor, cursorColor]) expect(ratio(mark, field)).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it('the icon of a button that is off is at least 4.5:1, and not that of one that works', async () => {
    colorScheme.mockReturnValue(theme);
    const buttons = (onPress: (() => void) | null) => (
      <>
        <IconButton icon="back" tooltip="Plain" onPress={onPress} />
        <GlassIconButton icon="week" tooltip="Framed" onPress={onPress} />
      </>
    );
    const { rerender } = await render(buttons(() => {}));
    const ink = (name: string) => {
      const [line] = screen.getByTestId(`icon-${name}`, { includeHiddenElements: true }).queryAll((n) => n.type === 'RNSVGPath');
      const argb = (line!.props.stroke.payload as number).toString(16);
      return `#${argb.slice(2)}${argb.slice(0, 2)}`;
    };
    const working = ['back', 'week'].map(ink);
    await rerender(buttons(null));
    for (const [i, name] of ['back', 'week'].entries()) {
      expect(ink(name)).not.toBe(working[i]);
      for (const back of surfaces) expect(ratio(ink(name), on(back, c.fillOff))).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('the shape of a switch is at least 3:1 in each state, and one that is off differs from one that works', async () => {
    colorScheme.mockReturnValue(theme);
    const drawn = async (value: boolean, enabled: boolean) => {
      const { unmount } = await render(<SwitchTrack value={value} enabled={enabled} />);
      const track = screen.root!;
      const [face, thumb] = [track, track.children[0] as typeof track].map((view) => StyleSheet.flatten(view.props.style as ViewStyle)!);
      await unmount();
      expect([face!.opacity, thumb!.opacity]).toEqual([undefined, undefined]);
      return { face: face!.backgroundColor as string, line: face!.outlineColor as string | undefined, thumb: thumb!.backgroundColor as string };
    };
    const live = { on: await drawn(true, true), off: await drawn(false, true) };
    const still = { on: await drawn(true, false), off: await drawn(false, false) };
    for (const back of surfaces.flatMap((b) => [b, on(b, c.fill)])) {
      for (const { face } of [live.on, still.on]) expect(ratio(face, back)).toBeGreaterThanOrEqual(3);
      for (const { face, line } of [live.off, still.off]) {
        expect(ratio(line!, back)).toBeGreaterThanOrEqual(3);
        expect(ratio(line!, on(back, face))).toBeGreaterThanOrEqual(3);
      }
      for (const { face, thumb } of [still.on, still.off]) expect(ratio(thumb, on(back, face))).toBeGreaterThanOrEqual(3);
    }
    expect(still.on.face).not.toBe(live.on.face);
    expect(still.off.thumb).not.toBe(live.off.thumb);
  });

  it('icons and dots are at least 3:1', () => {
    for (const back of [...solid, ...glass]) {
      for (const tone of ['accent', 'warning', 'danger'] as const) expect(ratio(toneColor(c, tone), back)).toBeGreaterThanOrEqual(3);
      expect(ratio(c.accentFill, on(back, c.accentTint))).toBeGreaterThanOrEqual(3);
    }
  });

  // In dark a lighter accent is worse under the white number, and a darker one on the dialog.
  const today = map === 'DARK' ? 3.2 : 4.5;
  it(`today in the iPhone's calendar is at least ${today}:1, chosen or not`, () => {
    expect(ratio('#FFFFFF', parse(c.accentPicker).rgb)).toBeGreaterThanOrEqual(today);
    for (const back of [...solid, ...dialog]) {
      expect(ratio(c.accentPicker, back)).toBeGreaterThanOrEqual(today);
      expect(ratio(c.accentPicker, on(back, withAlpha(c.accentPicker, 0.12)))).toBeGreaterThanOrEqual(today);
    }
  });

  it('the line of what is chosen is at least 3:1 to the panel, to a card and to its own fill', () => {
    for (const back of surfaces) {
      for (const beside of [back, on(back, c.fill), on(back, c.accentTint)]) expect(ratio(c.accentLine, beside)).toBeGreaterThanOrEqual(3);
    }
  });

  it('the tabs are readable over a button that scrolls behind them', () => {
    const bar = on(parse(c.accentFill).rgb, c.glassBottom);
    expect(ratio(c.labelSecondary, bar)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c.labelPrimary, bar)).toBeGreaterThanOrEqual(4.5);
    expect(ratio(c.accentFill, on(bar, c.accentTint))).toBeGreaterThanOrEqual(3);
  });

  it('the icon on the tile of a category is at least 3:1', () => {
    for (const category of Object.keys(categoryColors) as Category[]) {
      const ink = categoryInk(category, map === 'DARK');
      for (const back of [...solid, ...glass]) expect(ratio(ink, on(back, withAlpha(ink, 0.15)))).toBeGreaterThanOrEqual(3);
    }
  });
});

describe('the type ramp', () => {
  it('has the sizes and weights of the design', () => {
    expect(type.title2).toMatchObject({ fontSize: 22, lineHeight: 28, fontWeight: '700' });
    expect(type.headline).toMatchObject({ fontSize: 17, lineHeight: 22, fontWeight: '600' });
    expect(type.body).toMatchObject({ fontSize: 17, lineHeight: 22, fontWeight: '400' });
    expect(type.caption.fontSize).toBe(12);
  });

  it('feeds the text roles, which take their color from the theme', async () => {
    colorScheme.mockReturnValue('dark');
    await render(
      <>
        <Text variant="titleMedium">title</Text>
        <Text variant="bodySmall">small</Text>
      </>,
    );
    const title = StyleSheet.flatten(screen.getByText('title').props.style as TextStyle) ?? {};
    expect(title.fontSize).toBe(17);
    expect(title.color).toBe(darkColors.labelPrimary);
    expect(StyleSheet.flatten(screen.getByText('small').props.style as TextStyle)?.color).toBe(darkColors.labelSecondary);
  });
});

describe('spacing, radii and shadows', () => {
  it('sit on the 4 pt grid, and the radii of the web app grow with the surface', () => {
    for (const v of Object.values(space)) expect(v % 4).toBe(0);
    expect(space.tapMin).toBe(44);
    expect([radii.control, radii.card, radii.sheet, radii.panel]).toEqual([10, 12, 18, 20]);
  });

  it('a surface has a hairline and two shadows', () => {
    expect(elevation(lightColors, 'floating').split(', ')).toHaveLength(3);
    expect(elevation(lightColors, 'floating')).toContain(`0px 0px 0px 1px ${lightColors.edge}`);
    expect(elevation(darkColors, 'raised')).toContain('0px 3px 10px #02061');
  });

  it('buttons meet the tap target', async () => {
    await render(
      <>
        <TextButton label="Text" onPress={() => {}} />
        <FilledButton label="Filled" onPress={() => {}} />
      </>,
    );
    const height = (name: string) =>
      StyleSheet.flatten(screen.getByRole('button', { name }).props.style as ViewStyle)?.minHeight as number;
    expect(height('Text')).toBeGreaterThanOrEqual(space.tapMin);
    expect(height('Filled')).toBeGreaterThanOrEqual(space.tapMin);
  });
});
