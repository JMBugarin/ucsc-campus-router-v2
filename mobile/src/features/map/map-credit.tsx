import { StyleSheet } from 'react-native';

import { useServices } from '@/app-services';
import { IconButton, TextButton } from '@/components/buttons';
import { Dialog, useAlone, useOverlay } from '@/components/overlay';
import { Text } from '@/components/text';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';

import { mapCredits } from './map-style';

/** The credits that the map data requires, behind an info button. */
export function MapCredit() {
  const { openUrl } = useServices();
  const { open } = useOverlay();
  const alone = useAlone();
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
  return <IconButton icon="info" tooltip="Map credits" onPress={() => void alone(show)} />;
}

const styles = StyleSheet.create({
  link: { paddingVertical: space.sm, textDecorationLine: 'underline' },
});
