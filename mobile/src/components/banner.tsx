import type { ReactNode } from 'react';
import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { useAnnouncement } from '@/components/announcement';
import { TextButton } from '@/components/buttons';
import { Icon, type IconName } from '@/components/icon';
import { LinearProgress } from '@/components/progress';
import { Text } from '@/components/text';
import { toneColor, toneWash, type Tone } from '@/theme/colors';
import { edge, radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

const toneIcons: Record<Tone, IconName> = { accent: 'info', success: 'check', warning: 'warn', danger: 'warn' };

/** Text on a wash in the color of its tone, with an icon that says the same without color. */
export function Banner({ tone = 'accent', icon, title, children, style }: {
  tone?: Tone;
  icon?: IconName;
  title?: string;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors: c } = useTheme();
  const { wash, line } = toneWash(c, tone);
  return (
    <View style={[styles.banner, { backgroundColor: wash }, edge(line), style]}>
      <Icon name={icon ?? toneIcons[tone]} size={20} color={toneColor(c, tone)} />
      <View style={styles.text}>
        {title === undefined ? null : <Text style={type.headline}>{title}</Text>}
        {children}
      </View>
    </View>
  );
}

/** What is wrong with the input or with an action. The caller reads it out (`useAnnouncement`). */
export function Problem({ text, style, maxFontSizeMultiplier }: { text: string; style?: StyleProp<ViewStyle>; maxFontSizeMultiplier?: number }) {
  return (
    <Banner tone="danger" style={style}>
      <Text accessibilityLiveRegion="polite" maxFontSizeMultiplier={maxFontSizeMultiplier} style={type.subhead}>{text}</Text>
    </Banner>
  );
}

export type BannerKind = 'offline' | 'stale' | 'updating';

const kinds: Record<BannerKind, { tone: Tone; icon: IconName }> = {
  offline: { tone: 'warning', icon: 'offline' },
  stale: { tone: 'accent', icon: 'clock' },
  updating: { tone: 'accent', icon: 'sync' },
};

/** Says plainly that what is on screen comes from the phone's memory, or that it is asking again. */
export function StatusBanner({ kind, title, body, actionLabel, onAction }: {
  kind: BannerKind;
  title: string;
  body: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  useAnnouncement(`${title}. ${body}`);
  return (
    <View accessibilityLiveRegion="polite">
      <Banner {...kinds[kind]} title={title}>
        <Text style={type.subhead}>{body}</Text>
        {kind === 'updating' ? <LinearProgress style={styles.progress} /> : null}
        {actionLabel === undefined ? null : <TextButton label={actionLabel} onPress={onAction} style={styles.action} />}
      </Banner>
    </View>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: space.sm, paddingVertical: 10, borderRadius: radii.control },
  text: { flex: 1 },
  progress: { marginTop: space.xs },
  action: { alignSelf: 'flex-start', marginStart: -14 },
});
