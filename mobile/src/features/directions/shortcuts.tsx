import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { OutlinedButton } from '@/components/buttons';
import { SideBySide } from '@/components/controls';
import { usePanel } from '@/components/panel';
import { Text } from '@/components/text';
import { useChooseHome } from '@/features/navigation/tabs';
import { withFinals } from '@/features/schedule/finals';
import { planDay } from '@/features/today/day-plan';
import { valueOf } from '@/lib/async-value';
import { holidaysOf } from '@/lib/campus/terms';
import { space } from '@/theme/scale';

import { walkTarget, type WalkTarget } from './directions';

/** Whether the shortcuts are on the map: a low panel hides its own copy, and large text needs the panel's width. */
export function useFloatingShortcuts() {
  const { detent, layout } = usePanel();
  return useWindowDimensions().fontScale <= 1.5 && detent === 'peek' && !layout.side;
}

export function Shortcuts() {
  const { show } = usePanel();
  const floating = useFloatingShortcuts();
  const { fontScale } = useWindowDimensions();
  const s = useServices();
  const chooseHome = useChooseHome();
  const open = (destination: WalkTarget) => {
    s.directions.open(destination);
    show(fontScale > 1.5 ? 'full' : 'half');
  };
  const home = s.housing().byId(useStore(s.home));
  const holidays = holidaysOf(s.terms, s.academic);
  const next = planDay({ meetings: withFinals(valueOf(useStore(s.schedule)) ?? [], s.academic, holidays), now: useStore(s.now), holidays }).next;
  const homeButton = home
    ? <OutlinedButton icon="home" label="Home" onPress={() => open({ label: home.name, point: home.point })} />
    : <OutlinedButton icon="home" label="Set home" onPress={chooseHome} />;
  if (!next) return homeButton;
  const room = s.campus().resolve(next.meeting.location);
  const target = room.room !== null && room.roomKnown !== false ? walkTarget(s.campus(), next.meeting.location) : null;
  const label = 'Next: ' + next.meeting.course;
  const nextButton = target
    ? <OutlinedButton label={label} onPress={() => open({ ...target, until: next.end.millisecondsSinceEpoch })} />
    : <Text>{label} · Room unknown</Text>;
  return floating
    ? <View style={styles.row}>{nextButton}{homeButton}</View>
    : <SideBySide primary={nextButton} secondary={homeButton} />;
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs },
});
