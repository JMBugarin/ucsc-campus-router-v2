import { useServices, useStore } from '@/app-services';
import { FilledButton, IconButton, OutlinedButton, TextButton } from '@/components/buttons';
import { PanelPage, usePanel } from '@/components/panel';
import { Text } from '@/components/text';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { timeText } from '@/lib/time/pacific';

import { driveDistance } from '../../../../web/src/routing/distances';
import type { DrivingState } from './driving';
import { parkingText } from './lot-options';
import { TurnBanner, useFloatingBanner } from './turn-banner';

/** The panel during a drive: few and large things, since the car moves. */
export function DrivingPage({ drive }: { drive: DrivingState }) {
  const s = useServices();
  const { show } = usePanel();
  const muted = useStore(s.driving.muted);
  const save = useSaveSetting();
  const floating = useFloatingBanner();
  const { to, route, left, parked, arrive, near } = drive;
  const park = () => {
    const at = s.clock();
    const car = s.driving.park();
    s.directions.walkOn(to, car ? { ...car, at } : { lat: route.lot.lat, lon: route.lot.lng, accuracy: 0, heading: null, at });
    show('half');
  };
  const end = () => {
    s.driving.end();
    s.directions.open(to);
  };
  return (
    <PanelPage
      title={near ? 'Park here' : 'Driving'}
      actions={<IconButton icon={muted ? 'soundOff' : 'sound'} tooltip={muted ? 'Turn the voice on' : 'Turn the voice off'} onPress={() => save(s.driving.mute(!muted))} />}>
      {!floating && <TurnBanner drive={drive} />}
      <Text variant="titleMedium">{driveDistance(left)} · Park {timeText(parked)} · Arrive {timeText(arrive)}</Text>
      <Text variant="labelLarge">{route.lot.name}</Text>
      <Text color="labelSecondary">{parkingText(route)}</Text>
      {near ? <FilledButton label="I parked" icon="walk" onPress={park} /> : <OutlinedButton label="I parked" icon="walk" onPress={park} />}
      <TextButton label="End drive" onPress={end} />
    </PanelPage>
  );
}
