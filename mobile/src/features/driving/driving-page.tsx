import { useEffect, useRef, useState } from 'react';

import { useServices, useStore } from '@/app-services';
import { FilledButton, IconButton, OutlinedButton, TextButton } from '@/components/buttons';
import { PanelPage, usePanel } from '@/components/panel';
import { Text } from '@/components/text';
import { findPosition, type Position } from '@/features/directions/location';
import { AllSteps } from '@/features/directions/steps';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { timeText } from '@/lib/time/pacific';

import { driveDistance } from '../../../../web/src/routing/distances';
import { metres } from '../../../../web/src/state/tracking';
import { carPosition, type DrivingState } from './driving';
import { lotTarget, parkingText } from './lot-options';
import { TurnBanner, useFloatingBanner } from './turn-banner';

/** From further away a car is not at its lot. */
const lotMetres = 350;

/** The panel during a drive: few and large things, since the car moves. */
export function DrivingPage({ drive }: { drive: DrivingState }) {
  const s = useServices();
  const { show } = usePanel();
  const muted = useStore(s.driving.muted);
  const save = useSaveSetting();
  const floating = useFloatingBanner();
  const { to, route, left, parked, arrive, near, stopped } = drive;
  const { lot } = route;
  const step = route.drive.indexOf(drive.next);
  /** What the phone knows of a car that is not at its lot. */
  const [parking, setParking] = useState<'finding' | { car: Position | null; far: number } | null>(null);
  const cancel = useRef<() => void>(undefined);
  useEffect(() => () => cancel.current?.(), []);
  const walk = (car: Position) => {
    s.driving.end();
    s.directions.walkOn(to, car);
    show('half');
  };
  const walkFromLot = () => {
    s.driving.end();
    s.directions.walkFrom(to, lotTarget(lot), s.clock());
    show('half');
  };
  const check = (car: Position | null) => {
    const far = car ? metres(car, { lat: lot.lat, lon: lot.lng }) : Infinity;
    if (car && far <= lotMetres) walk(car);
    else setParking({ car, far });
  };
  const park = () => {
    const car = s.driving.recent(Date.now());
    if (car) return check(car);
    setParking('finding');
    cancel.current = findPosition(check, (fix) => carPosition(fix, Date.now()));
  };
  const end = () => {
    s.driving.end();
    s.directions.open(to);
  };
  return (
    <PanelPage
      title={stopped ? 'Did you park?' : !near ? 'Driving' : route.allowed ? 'Park here' : 'Check the sign'}
      actions={<IconButton icon={muted ? 'soundOff' : 'sound'} tooltip={muted ? 'Turn the voice on' : 'Turn the voice off'} onPress={() => save(s.driving.mute(!muted))} />}>
      {!floating && <TurnBanner drive={drive} />}
      <Text variant="titleMedium">{driveDistance(left)} · Park {timeText(parked)} · Arrive {timeText(arrive)}</Text>
      <Text variant="labelLarge">{route.lot.name}</Text>
      <Text color="labelSecondary">{parkingText(route)}</Text>
      {parking !== null && parking !== 'finding' ? <>
        <Text accessibilityRole="alert">{parking.car ? `You are ${driveDistance(parking.far)} from ${lot.name}. Where is your car?` : 'Your location is not known. Where is your car?'}</Text>
        {parking.car && <OutlinedButton label="Here" icon="locate" onPress={() => walk(parking.car!)} />}
        <OutlinedButton label={'At ' + lot.name} icon="parking" onPress={walkFromLot} />
        <TextButton label="Keep driving" onPress={() => setParking(null)} />
      </> : near ? <FilledButton label={parking ? 'Finding your car…' : 'I parked'} icon="walk" onPress={parking ? null : park} />
        : <OutlinedButton label={parking ? 'Finding your car…' : 'I parked'} icon="walk" onPress={parking ? null : park} />}
      {stopped && <TextButton label="Still looking for a space" onPress={() => s.driving.resume()} />}
      <AllSteps route={route} mode="drive" now={step < 0 ? undefined : step} />
      <TextButton label="End drive" onPress={end} />
    </PanelPage>
  );
}
