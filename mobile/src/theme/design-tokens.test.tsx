import { render, renderHook, screen } from '@testing-library/react-native';
import { StyleSheet, type TextStyle, type ViewStyle } from 'react-native';

import { FilledButton, TextButton } from '@/components/buttons';
import { Text } from '@/components/text';
import { darkColors, lightColors, statusFill, statusOn, type AppColors } from '@/theme/colors';
import { boxShadow, elevation, glassLevels, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

jest.mock('react-native/Libraries/Utilities/useColorScheme', () => ({ __esModule: true, default: jest.fn(() => 'light') }));

const colorScheme = jest.requireMock<{ default: jest.Mock }>('react-native/Libraries/Utilities/useColorScheme').default;

type Rgba = { r: number; g: number; b: number; a: number };

const parse = (hex: string): Rgba => {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255;
  return { r: n(1), g: n(3), b: n(5), a: hex.length === 9 ? n(7) : 1 };
};

const lin = (v: number) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4));
const lum = (c: Rgba) => 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);

function ratio(a: string | Rgba, b: string | Rgba): number {
  const x = lum(typeof a === 'string' ? parse(a) : a);
  const y = lum(typeof b === 'string' ? parse(b) : b);
  return (x > y ? x + 0.05 : y + 0.05) / (x > y ? y + 0.05 : x + 0.05);
}

/** Flutter's `Color.alphaBlend` over an opaque background. */
function over(tint: string, back: string): Rgba {
  const f = parse(tint);
  const g = parse(back);
  const mix = (a: number, b: number) => f.a * a + (1 - f.a) * b;
  return { r: mix(f.r, g.r), g: mix(f.g, g.g), b: mix(f.b, g.b), a: 1 };
}

afterEach(() => {
  jest.restoreAllMocks();
  colorScheme.mockReturnValue('light');
});

describe('colour tokens resolve for each brightness', () => {
  it('the light scheme carries the light tokens, the dark scheme the dark ones', async () => {
    colorScheme.mockReturnValue('light');
    const light = await renderHook(() => useTheme());
    expect(light.result.current).toEqual({ colors: lightColors, dark: false });
    colorScheme.mockReturnValue('dark');
    const dark = await renderHook(() => useTheme());
    expect(dark.result.current).toEqual({ colors: darkColors, dark: true });
  });

  it('key values match the design', () => {
    expect(lightColors.accentFill).toBe('#003C6C');
    expect(darkColors.accentFill).toBe('#78B7F2');
    expect(lightColors.bgCanvas).toBe('#F2F2F7');
    expect(darkColors.bgCanvas).toBe('#000000');
    expect(parse(darkColors.glassTint).a).toBeCloseTo(0.78, 2);
    expect(parse(darkColors.glassTintStrong).a).toBeCloseTo(0.88, 2);
    expect(parse(lightColors.glassTint).a).toBeCloseTo(0.72, 2);
    expect(parse(lightColors.glassTintStrong).a).toBeCloseTo(0.86, 2);
  });

  it('status colours are named by word', () => {
    expect(statusFill(lightColors, 'late')).toBe(lightColors.statusLateFill);
    expect(statusOn(darkColors, 'tight')).toBe(darkColors.statusTightOn);
    expect(statusFill(lightColors, 'unknown')).toBe(lightColors.labelSecondary);
  });
});

describe('contrast the design promises', () => {
  const mapColours = ['#F1EEE6', '#CFE3B9', '#AAD3DF', '#D9D0C9', '#FFFFFF', '#F7E08A', '#C9C3B6', '#5F6B55'];
  const darkMapColours = ['#20262B', '#2B4033', '#1E3A4A', '#3A3F45', '#4A5259', '#8A7A3A', '#12161A', '#A9B4A2'];

  describe.each([
    ['light', lightColors],
    ['dark', darkColors],
  ] as [string, AppColors][])('%s', (name, c) => {
    it('text on solid surfaces is at least 4.5:1', () => {
      for (const back of [c.surfaceContent, c.bgCanvas, c.surfaceGlassFallback]) {
        expect(ratio(c.labelPrimary, back)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c.labelSecondary, back)).toBeGreaterThanOrEqual(4.5);
        expect(ratio(c.accentText, back)).toBeGreaterThanOrEqual(4.5);
      }
      expect(ratio(c.accentOnFill, c.accentFill)).toBeGreaterThanOrEqual(4.5);
      for (const s of ['ok', 'tight', 'late']) expect(ratio(statusOn(c, s), statusFill(c, s))).toBeGreaterThanOrEqual(4.5);
      expect(ratio(c.labelPrimary, c.bannerFill)).toBeGreaterThanOrEqual(4.5);
    });

    it('text on glass is at least 4.5:1 over the worst map colour', () => {
      const maps = name === 'light' ? mapColours : darkMapColours;
      for (const tint of [c.glassTint, c.glassTintStrong]) {
        for (const fg of [c.labelPrimary, c.labelSecondary, c.accentText]) {
          for (const back of maps) expect(ratio(fg, over(tint, back))).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const back of maps) expect(ratio(c.accentOnFill, over(c.glassProminentTint, back))).toBeGreaterThanOrEqual(4.5);
    });
  });
});

describe('the type ramp', () => {
  it('uses the design sizes and line heights', () => {
    expect(type.display.fontSize).toBe(48);
    expect(type.largeTitle.fontSize).toBe(34);
    expect(type.body.fontSize).toBe(17);
    expect(type.caption.fontSize).toBe(12);
    expect(type.body.lineHeight! / type.body.fontSize!).toBeCloseTo(22 / 17, 3);
    expect(type.headline.fontWeight).toBe('600');
    expect(type.title1.fontWeight).toBe('700');
  });

  it('feeds the Material roles and takes its colour from the theme', async () => {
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

describe('spacing, radii and glass levels', () => {
  it('sit on the 4 pt grid and the glass levels grow', () => {
    for (const v of [space.xxs, space.xs, space.sm, space.md, space.lg, space.xl, space.xxl]) expect(v % 4).toBe(0);
    expect(space.tapMin).toBe(44);
    expect(radii.glass).toBe(28);
    expect(glassLevels.small.radius).toBeLessThan(glassLevels.regular.radius);
    expect(glassLevels.regular.radius).toBeLessThan(glassLevels.strong.radius);
    expect(glassLevels.regular.shadow).toBe(boxShadow(0x29, 8, 24));
    expect(elevation.raised).toBe('0px 1px 4.46px rgba(0, 0, 0, 0.078)');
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
