import { useServices, useStore } from '@/app-services';
import { OutlinedButton } from '@/components/buttons';
import { SideBySide } from '@/components/controls';
import { Text } from '@/components/text';
import { useChooseHome } from '@/features/navigation/tabs';
import { dayPlanOf } from '@/features/today/today-controller';
import { valueOf } from '@/lib/async-value';
import { walkTarget } from './directions';

export function Shortcuts() {
  const s = useServices();
  const chooseHome = useChooseHome();
  const home = s.housing().byId(useStore(s.home));
  const next = valueOf(dayPlanOf(useStore(s.schedule), s.terms, null, useStore(s.now)))?.next?.meeting;
  const homeButton = home
    ? <OutlinedButton icon="home" label="Home" onPress={() => s.directions.open({ label: home.name, point: home.point })} />
    : <OutlinedButton icon="home" label="Set home" onPress={chooseHome} />;
  if (!next) return homeButton;
  const room = s.campus().resolve(next.location);
  const target = room.roomKnown === true ? walkTarget(s.campus(), next.location) : null;
  const label = 'Next: ' + next.course;
  return <SideBySide primary={target
    ? <OutlinedButton label={label} onPress={() => s.directions.open(target)} />
    : <Text>{label} · Room unknown</Text>} secondary={homeButton} />;
}
