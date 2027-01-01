import type { ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { OutlinedButton } from '@/components/buttons';
import { SideBySide } from '@/components/controls';
import { usePanel } from '@/components/panel';
import { Text } from '@/components/text';
import { useChooseHome, useSelectTab } from '@/features/navigation/tabs';
import { withFinals } from '@/features/schedule/finals';
import { planDay } from '@/features/today/day-plan';
import { valueOf } from '@/lib/async-value';
import { holidaysOf } from '@/lib/campus/terms';
import { isoDate, pacificTime } from '@/lib/time/pacific';
import type { TZDateTime } from '@/lib/time/tz-date-time';
import { space } from '@/theme/scale';

import { homeTarget, walkTarget, type WalkTarget } from './directions';

const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Nothing for today, then `Mon`, and `Jan 11` from a week on. */
function dayText(day: TZDateTime, now: number): string {
  if (isoDate(day) === isoDate(pacificTime(now))) return '';
  return day.millisecondsSinceEpoch - now < 6 * 86_400_000 ? weekdays[day.weekday % 7]! : `${months[day.month - 1]} ${day.day}`;
}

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
  const selectTab = useSelectTab();
  const open = (destination: WalkTarget) => {
    s.directions.open(destination);
    show(fontScale > 1.5 ? 'full' : 'half');
  };
  const home = s.housing().byId(useStore(s.home));
  const holidays = holidaysOf(s.terms, s.academic);
  const now = useStore(s.now);
  const next = planDay({ meetings: withFinals(valueOf(useStore(s.schedule)) ?? [], s.academic, holidays), now, holidays }).next;
  const homeButton = home
    ? <OutlinedButton icon="home" label="Home" onPress={() => open(homeTarget(home.name, home.point, home.area))} />
    : <OutlinedButton icon="home" label="Set home" onPress={chooseHome} />;
  const both = (nextButton: ReactNode) => floating
    ? <View style={styles.row}>{nextButton}{homeButton}</View>
    : <SideBySide primary={nextButton} secondary={homeButton} />;
  if (!next) return both(<OutlinedButton icon="calendar" label="Add classes" onPress={() => selectTab('schedule')} />);
  const room = s.campus().resolve(next.meeting.location);
  const target = room.room !== null && room.roomKnown !== false ? walkTarget(s.campus(), next.meeting.location) : null;
  const label = ['Next: ' + next.meeting.course, dayText(next.start, now)].filter(Boolean).join(' · ');
  const nextButton = target
    ? <OutlinedButton label={label} onPress={() => open({ ...target, until: next.end.millisecondsSinceEpoch })} />
    : <Text>{label} · Room unknown</Text>;
  return both(nextButton);
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.xs },
});
