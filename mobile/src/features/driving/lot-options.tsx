import { Platform, View } from 'react-native';

import { useServices } from '@/app-services';
import { OutlinedButton } from '@/components/buttons';
import { ListRow } from '@/components/rows';
import { Text } from '@/components/text';
import type { WalkTarget } from '@/features/directions/directions';
import { useOpenDirections } from '@/features/directions/go-buttons';
import { GeoPoint } from '@/lib/campus/geo';
import { timeText } from '@/lib/time/pacific';

import type { DrivePlan, DriveRoute, Lot } from '../../../../web/src/routing/drive-types';

export const lotTarget = ({ name, lat, lng, entrance }: Lot): WalkTarget => ({ label: name, point: new GeoPoint(entrance?.lat ?? lat, entrance?.lng ?? lng) });

export const parkingText = ({ parking }: DriveRoute) => [parking.label, parking.detail].filter(Boolean).join(' · ');

const minutes = (ms: number) => Math.max(1, Math.round(ms / 60_000));

/** Whether to drive there: this person may park, or only the sign knows. */
export const canDriveTo = ({ allowed, parking }: DriveRoute) => allowed || parking.kind === 'unknown';

/** What a drive takes: "Drive 12 min · Park 4 min · Walk 6 min". */
function partsText({ leave, parked, arrive, walkSeconds }: DriveRoute) {
  const walk = walkSeconds * 1000;
  return `Drive ${minutes(parked - leave)} min · Park ${minutes(arrive - parked - walk)} min · Walk ${minutes(walk)} min`;
}

/** The lots to drive to, or why there is none. */
export function LotOptions({ plan, chosen }: { plan: DrivePlan; chosen?: DriveRoute }) {
  const s = useServices();
  const { drive } = useOpenDirections();
  if (plan.kind === 'rematch') return <Text>We can’t tell which road you’re on. Choose My location again.</Text>;
  if (plan.kind === 'none' && plan.partial) return <Text>No lot we could reach fits your permit or stay.</Text>;
  if (plan.kind === 'none' && plan.current) {
    const reason = plan.current === 'closed' ? 'Every nearby lot is closed now.' : 'No available lot fits your permit or stay now.';
    return <Text>{reason} We can’t check parking for your arrival.</Text>;
  }
  if (plan.kind === 'none') return <Text color="labelSecondary">{plan.near ? 'Every parking lot near here is closed then' : 'No parking lot is close enough to walk from'}</Text>;
  if (plan.kind === 'outside') {
    return (
      <View>
        <Text>Your start is outside the roads of this app. You can use {plan.lot.name} as a map reference. We don’t know when you’ll arrive or whether you can park there for your stay. Check the sign before you park.</Text>
        <OutlinedButton label={Platform.OS === 'android' ? 'Drive with Google Maps' : 'Drive with Apple Maps'} icon="car" onPress={() => void drive(lotTarget(plan.lot))} />
      </View>
    );
  }
  if (!chosen) return null;
  const paid = plan.routes.some(({ parking }) => parking.kind === 'pay');
  const none = plan.noneAllowed || plan.routes.every(({ parking }) => parking.kind === 'pay');
  return (
    <View>
      <Text variant="labelLarge">{partsText(chosen)}</Text>
      {none && <Text>{paid ? 'No free lot fits your stay. The nearest paid one is first.' : 'No lot here fits your stay. Check the signs.'}</Text>}
      {plan.routes.map((route) => (
        <ListRow key={route.lot.id} flush icon="parking" category="parking" title={route.lot.name} selected={route.lot.id === chosen.lot.id}
          subtitle={`${parkingText(route)}\n${minutes(route.walkSeconds * 1000)} min walk · Arrive ${timeText(route.arrive)}`} onPress={() => s.directions.chooseLot(route)} />
      ))}
      <Text variant="labelMedium">The sign at the lot decides.</Text>
    </View>
  );
}
