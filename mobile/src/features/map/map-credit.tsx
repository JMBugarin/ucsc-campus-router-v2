import { StyleSheet } from 'react-native';

import { useServices } from '@/app-services';
import { TextButton } from '@/components/buttons';
import { GlassIconButton } from '@/components/controls';
import { Dialog, useOverlay } from '@/components/overlay';
import { Text } from '@/components/text';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';

import { mapCredits } from './map-style';

/** The credits that the map data requires, behind an info button. It belongs where no panel covers it. */
export function MapCredit() {
  const { openUrl } = useServices();
  const { open } = useOverlay();
  const show = () =>
    open((close) => (
      <Dialog title="Map credits" onDismiss={() => close()} actions={<TextButton label="Close" onPress={() => close()} />}>
        {mapCredits.map(({ label, url }) => (
          <Text
            key={url}
            accessibilityRole="link"
            style={[type.body, styles.link]}
            onPress={() => void openUrl(url).catch(() => {})}>
            {label}
          </Text>
        ))}
      </Dialog>
    ));
  return <GlassIconButton icon="info" tooltip="Map credits" onPress={() => void show()} />;
}

const styles = StyleSheet.create({
  link: { paddingVertical: space.sm, textDecorationLine: 'underline' },
});
