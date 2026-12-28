import { Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { useServices } from '@/app-services';
import { TextButton } from '@/components/buttons';
import { GlassSurface } from '@/components/glass';
import { Dialog, useOverlay } from '@/components/overlay';
import { Text } from '@/components/text';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { mapCredits } from './map-style';

/** The credits that the map data requires, behind an info button. It belongs where no panel covers it. */
export function MapCredit() {
  const { openUrl } = useServices();
  const { open } = useOverlay();
  const { colors: c } = useTheme();
  const show = () =>
    open((close) => (
      <Dialog title="Map credits" onDismiss={() => close()} actions={<TextButton label="Close" onPress={() => close()} />}>
        {mapCredits.map(({ label, url }) => (
          <Text
            key={url}
            accessibilityRole="link"
            style={[type.body, styles.link, { color: c.accentText }]}
            onPress={() => void openUrl(url).catch(() => {})}>
            {label}
          </Text>
        ))}
      </Dialog>
    ));
  return (
    <GlassSurface level="small" radius={radii.pill}>
      <Pressable accessibilityRole="button" accessibilityLabel="Map credits" onPress={() => void show()} style={styles.button}>
        {/* The info icon of the web app. */}
        <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={c.labelPrimary} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round">
          <Path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v5M12 8h.01" />
        </Svg>
      </Pressable>
    </GlassSurface>
  );
}

const styles = StyleSheet.create({
  button: { width: space.tapMin, height: space.tapMin, alignItems: 'center', justifyContent: 'center' },
  link: { paddingVertical: space.sm },
});
