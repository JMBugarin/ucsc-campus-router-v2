import { render, renderHook, screen } from '@testing-library/react-native';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { FilledButton, TextButton } from '@/components/buttons';
import { Text } from '@/components/text';
import { categoryColors, categoryInk, darkColors, lightColors, secondLine, toneColor, toneWash, withAlpha, type AppColors, type Category, type ColorToken } from '@/theme/colors';
import { elevation, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));

const colorScheme = jest.requireMock<{ default: jest.Mock }>('react-native/Libraries/Utilities/useColorScheme').default;

const web = (file: string) => readFileSync(join(__dirname, '../../../web/src', file), 'utf8');

type Rgb = readonly [number, number, number];

const parse = (hex: string): { rgb: Rgb; a: number } => {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return { rgb: [n(1), n(3), n(5)], a: hex.length === 9 ? n(7) / 255 : 1 };
};

const lin = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : Math.pow((v / 255 + 0.055) / 1.055, 2.4));
const lum = ([r, g, b]: Rgb) => 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);

/** What shows of [color] on [back]. */
function on(back: Rgb, color: string, strength = 1): Rgb {
  const { rgb, a } = parse(color);
  const mix = (i: 0 | 1 | 2) => a * strength * rgb[i] + (1 - a * strength) * back[i];
  return [mix(0), mix(1), mix(2)];
}

function ratio(color: string, back: Rgb): number {
  const [x, y] = [lum(on(back, color)), lum(back)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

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
});

describe.each(themes)('contrast in the %s theme', (_name, c, map) => {
  const solid = [c.solidTop, c.solidBottom, c.bgCanvas].map((color) => parse(color).rgb);
  const glass = mapColors(map).flatMap((back) => [on(on(back, c.glassTop), c.sheen), on(back, c.glassTop), on(back, c.glassBottom)]);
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

  it('icons and dots are at least 3:1', () => {
    for (const back of [...solid, ...glass]) {
      for (const tone of ['accent', 'warning', 'danger'] as const) expect(ratio(toneColor(c, tone), back)).toBeGreaterThanOrEqual(3);
      expect(ratio(c.accentFill, on(back, c.accentTint))).toBeGreaterThanOrEqual(3);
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
