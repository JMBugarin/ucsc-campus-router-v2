import { Platform, StyleSheet, View } from 'react-native';

import { useServices } from '@/app-services';
import { OutlinedButton } from '@/components/buttons';
import { Icon, type IconName } from '@/components/icon';
import { useSnackbar } from '@/components/snackbar';
import { Card } from '@/components/surfaces';
import { Text } from '@/components/text';
import { toneColor, type Tone } from '@/theme/colors';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { AMP_PARK, readText, type Parking } from '../../../../web/src/data/parking';
import { parkingFile, useParking } from './parking-lots';

const looks: Record<Parking['kind'], { icon: IconName; tone: Tone }> = {
  free: { icon: 'check', tone: 'success' },
  pay: { icon: 'info', tone: 'accent' },
  permit: { icon: 'warn', tone: 'warning' },
  closed: { icon: 'close', tone: 'danger' },
  unknown: { icon: 'warn', tone: 'warning' },
};

/** Whether someone can park in this lot now, and how to pay. */
export function ParkingCard({ id }: { id: string }) {
  const { colors: c } = useTheme();
  const { openUrl } = useServices();
  const snackbar = useSnackbar();
  const parking = useParking()(id);
  if (parking === null) return null;
  const { icon, tone } = looks[parking.permitted ? 'free' : parking.kind];
  const openApp = async () => {
    const opened = await openUrl(Platform.OS === 'android' ? AMP_PARK.android : AMP_PARK.ios).catch(() => false);
    if (!opened) snackbar.show({ message: "Couldn't open AMP Park." });
  };
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <Icon name={icon} size={20} color={toneColor(c, tone)} />
        <Text accessibilityRole="header" style={[type.headline, styles.grow]}>
          {parking.label}
        </Text>
      </View>
      {parking.detail === undefined ? null : <Text style={type.subhead}>{parking.detail}</Text>}
      {parking.kind === 'pay' ? <OutlinedButton label="Open AMP Park" icon="parking" onPress={() => void openApp()} /> : null}
      <Text style={type.footnote} color="labelSecondary">
        {`UCSC's rules, read ${readText(parkingFile)}. The sign at the lot decides.`}
      </Text>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.sm, gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  grow: { flex: 1 },
});
