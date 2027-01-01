import { Platform, StyleSheet, View } from 'react-native';

import { useServices } from '@/app-services';
import { OutlinedButton } from '@/components/buttons';
import { Icon } from '@/components/icon';
import { useSnackbar } from '@/components/snackbar';
import { Card } from '@/components/surfaces';
import { Text } from '@/components/text';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { useStation } from './stations';

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** How many electric bikes a BCycle station has now, and the way to rent one. */
export function StationCard({ id }: { id: string }) {
  const { colors: c } = useTheme();
  const { openUrl } = useServices();
  const snackbar = useSnackbar();
  const status = useStation(id);
  const [title, detail] =
    status === 'loading' ? ['Checking for e-bikes…', null]
    : status === 'failed' ? ['Live numbers are not available', 'The BCycle app has them.']
    : !status.renting ? ['Not renting now', 'BCycle turned this station off for now.']
    : [`${count(status.bikes, 'e-bike')} to rent`, `${count(status.docks, 'free dock')} to return one`];
  const rent = async () => {
    const platform = Platform.OS === 'android' ? 'android' : 'iOS';
    const opened = await openUrl(`https://www.bcycle.com/applink?system_id=bcycle_santacruz&station_id=${id}&platform=${platform}`).catch(() => false);
    if (!opened) snackbar.show({ message: "Couldn't open BCycle." });
  };
  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <Icon name="ebike" size={20} color={c.labelPrimary} />
        <Text accessibilityRole="header" accessibilityLiveRegion="polite" style={[type.headline, styles.grow]}>{title}</Text>
      </View>
      {detail && <Text style={type.subhead}>{detail}</Text>}
      <OutlinedButton label="Rent with BCycle" icon="ebike" onPress={() => void rent()} />
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: space.sm, gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
  grow: { flex: 1 },
});
