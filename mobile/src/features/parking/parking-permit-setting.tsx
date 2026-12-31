import { View } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { Dropdown } from '@/components/fields';
import { Text } from '@/components/text';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { space } from '@/theme/scale';

import { PERMITS } from '../../../../web/src/data/parking';

export function ParkingPermitSetting() {
  const s = useServices();
  const save = useSaveSetting();
  return (
    <View style={{ gap: space.xxs, paddingVertical: space.xs }}>
      <Dropdown label="Parking permit" value={useStore(s.parkingPermit)} options={PERMITS} onChange={(permit) => save(s.parkingPermit.set(permit))} />
      <Text variant="bodySmall">The map shows where it works. It stays on this phone.</Text>
    </View>
  );
}
