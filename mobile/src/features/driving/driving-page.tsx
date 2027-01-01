import { useServices, useStore } from '@/app-services';
import { IconButton, OutlinedButton } from '@/components/buttons';
import { PanelPage } from '@/components/panel';
import { Text } from '@/components/text';
import { AllSteps } from '@/features/directions/steps';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { timeText } from '@/lib/time/pacific';

import { driveDistance } from '../../../../web/src/routing/distances';
import type { DrivingState } from './driving';
import { parkingText } from './lot-options';
import { TurnBanner, useFloatingBanner } from './turn-banner';

/** The panel during a drive: few and large things, since the car moves. */
export function DrivingPage({ drive }: { drive: DrivingState }) {
  const s = useServices();
  const muted = useStore(s.driving.muted);
  const save = useSaveSetting();
  const floating = useFloatingBanner();
  const { to, route, left, parked, arrive, near } = drive;
  const step = route.drive.indexOf(drive.next);
  const end = () => {
    s.driving.end();
    s.directions.open(to);
  };
  return (
    <PanelPage
      title={!near ? 'Driving' : route.allowed ? 'Park here' : 'Check the sign'}
      actions={<IconButton icon={muted ? 'soundOff' : 'sound'} tooltip={muted ? 'Turn the voice on' : 'Turn the voice off'} onPress={() => save(s.driving.mute(!muted))} />}>
      {!floating && <TurnBanner drive={drive} />}
      <Text variant="titleMedium">{driveDistance(left)}{route.walk.length > 0 && ` · Park ${timeText(parked)}`} · Arrive {timeText(arrive)}</Text>
      <Text variant="labelLarge">{route.lot.name}</Text>
      <Text color="labelSecondary">{parkingText(route)}</Text>
      <AllSteps route={route} mode="drive" now={step < 0 ? undefined : step} />
      <OutlinedButton label="End drive" onPress={end} />
    </PanelPage>
  );
}
