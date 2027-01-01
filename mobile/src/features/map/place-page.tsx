import { usePathname } from 'expo-router';
import { ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { FilledButton, IconButton, OutlinedButton } from '@/components/buttons';
import { Icon } from '@/components/icon';
import { usePanel } from '@/components/panel';
import { Card, SectionLabel } from '@/components/surfaces';
import { Text } from '@/components/text';
import { StationCard } from '@/features/bikes/station-card';
import { homeTarget, walkTarget, type WalkTarget } from '@/features/directions/directions';
import { roomPlaceId } from '@/features/feedback/easy-rooms';
import { RoomFeedback } from '@/features/feedback/room-feedback';
import { tabPaths } from '@/features/navigation/tabs';
import { ParkingCard } from '@/features/parking/parking-card';
import { lotOf } from '@/features/parking/parking-lots';
import { isRoom, type Place } from '@/features/search/place';
import { useSaveSetting } from '@/features/settings/use-save-setting';
import { NextBuses } from '@/features/transit/next-buses';
import type { RoomGuide } from '@/lib/campus/campus';
import type { GeoPoint } from '@/lib/campus/geo';
import { dartDateTimeTryParse } from '@/lib/dart/date';
import { dartRound } from '@/lib/dart/num';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { lotFacts } from '../../../../web/src/data/parking';
import { campusPlaceOf, kindLine, kindOf } from './campus-places';
import { HoursCard } from './hours-card';

const accessText: Record<string, string> = {
  outside: 'Outside access: the door is on a patio, plaza or outdoor walkway.',
  lobby: 'Inside the building: go in and find the room inside.',
  library: 'Inside the library: the room is past the library doors.',
};
const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** When and how a room guide was checked. */
export function checkedText(g: RoomGuide): string {
  const parsed = dartDateTimeTryParse(g.checked);
  let when = g.checked;
  if (parsed !== null) {
    const d = new Date(parsed.ms);
    const [year, month, day] = parsed.isUtc ? [d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()] : [d.getFullYear(), d.getMonth(), d.getDate()];
    when = `${months[month]} ${day}, ${year}`;
  }
  if (g.source === 'published') return `From ${g.cite ?? 'UCSC'}'s published directions, read ${when}.`;
  return g.source === 'student-tip' ? `From a student tip, checked ${when}.` : `Checked on foot ${when}.`;
}

/** Where the room is from the door where directions end. */
export function fromDoor(door: GeoPoint, room: GeoPoint): string {
  const m = door.metresTo(room);
  if (m < 6) return 'Directions end at the door nearest the room.';
  const about = Math.max(5, dartRound(m / 5) * 5);
  return `Directions end at the door nearest the room; the room is about ${about} m ${door.compassTo(room)} of it.`;
}

const sources: Record<string, string> = {
  osm: 'OpenStreetMap',
  'metro-gtfs': 'Santa Cruz METRO GTFS',
  'ucsc-facilities': 'UCSC campus map',
  taps: 'UCSC Transportation and Parking Services',
  bcycle: 'Santa Cruz BCycle',
};
const classroomData = 'UCSC classroom data + OpenStreetMap';

function factsOf(p: Place): [label: string, value: string][] {
  const onMap = campusPlaceOf(p);
  const lot = lotOf(p.buildingId);
  const names = (lot === null ? (onMap?.aliases ?? []) : []).slice(0, p.isHousing ? 3 : 6);
  return [
    ...(isRoom(p) ? [['Building', p.buildingName] as [string, string]] : []),
    ...(lot === null ? [] : lotFacts(lot)),
    ...(names.length > 0 ? [['Also known as', names.join(', ')] as [string, string]] : []),
    ...(p.point !== null ? [['Coordinates', `${p.point.lat.toFixed(5)}, ${p.point.lon.toFixed(5)}`] as [string, string]] : []),
    ['Source', (onMap && sources[onMap.source]) ?? classroomData],
  ];
}

/** All about the chosen place: what it is, how to get there, its door, its next buses. */
export function PlacePage({ place, onBack }: { place: Place; onBack: () => void }) {
  const s = useServices();
  const { layout } = usePanel();
  const large = useWindowDimensions().fontScale > 1.5;
  const shown = usePathname() === tabPaths.map;
  const save = useSaveSetting();
  const home = useStore(s.home);
  const campus = s.campus();
  const whole = !campus.buildings.has(place.buildingId);
  const isHome = place.isHousing && home === place.buildingId;
  const target: WalkTarget | null = !whole
    ? walkTarget(campus, place.query)
    : place.point === null
      ? null
      : place.isHousing ? homeTarget(place.label, place.point, place.buildingName, isHome) : { label: place.label, point: place.point, lot: lotOf(place.buildingId)?.id };
  const guide = whole ? null : campus.resolve(place.query).guide;
  const about = [kindLine(place), campus.roomFloor(place.buildingId, place.room)?.text, guide?.wing].filter((part) => part != null);
  return (
    <ScrollView
      scrollIndicatorInsets={{ bottom: layout.covered }}
      contentContainerStyle={[styles.page, { paddingBottom: layout.covered + space.md }]}>
      <View style={[styles.head, large && styles.top]}>
        <IconButton icon="back" tooltip="Back" onPress={onBack} />
        <View style={styles.grow}>
          <Text accessibilityRole="header" maxFontSizeMultiplier={2} style={type.title2}>
            {place.label}
          </Text>
          <Text style={type.subhead} color="labelSecondary">
            {about.join(' · ')}
          </Text>
        </View>
      </View>
      {target !== null ? <FilledButton label="Directions" icon="route" onPress={() => s.directions.open(place.until === undefined ? target : { ...target, until: place.until })} /> : null}
      {!isRoom(place) ? <HoursCard key={place.buildingId} id={place.buildingId} /> : null}
      <ParkingCard id={place.buildingId} />
      {kindOf(place) === 'ebike' && shown ? <StationCard id={place.buildingId} /> : null}
      {place.isHousing ? (
        <OutlinedButton
          label={isHome ? 'Remove home' : 'Set as home'}
          icon={isHome ? 'close' : 'home'}
          onPress={() => save(s.home.set(isHome ? null : place.buildingId))}
        />
      ) : null}
      {/* Unmounted on another tab, so it stops asking there and never shows old times on the way back. */}
      {place.stops !== undefined && shown ? (
        <View>
          <SectionLabel flush>Next buses</SectionLabel>
          <NextBuses stops={place.stops} />
        </View>
      ) : null}
      <View style={styles.facts}>
        {/* On an iPhone a text keeps its old width in a new text size, so a new one takes its place. */}
        {factsOf(place).map(([label, value]) => (
          <Fact key={`${label} ${large}`} label={label} value={value} large={large} />
        ))}
      </View>
      {isRoom(place) ? <Door place={place} guide={guide} target={target} /> : null}
      {place.room !== null && place.roomKnown === true ? <RoomFeedback room={roomPlaceId(place.buildingId, place.room)} /> : null}
    </ScrollView>
  );
}

function Fact({ label, value, large }: { label: string; value: string; large: boolean }) {
  return (
    <View accessible style={large ? null : styles.fact}>
      <Text style={[type.subhead, large ? null : styles.factLabel]} color="labelSecondary">
        {label}
      </Text>
      <Text style={[type.subhead, large ? null : styles.grow]}>{value}</Text>
    </View>
  );
}

/** The way from the door to the room, as far as someone has checked it. */
function Door({ place, guide, target }: { place: Place; guide: RoomGuide | null; target: WalkTarget | null }) {
  const { colors: c } = useTheme();
  const roomPoint = useServices().campus().resolve(place.query).roomPoint?.point ?? null;
  const lines = [
    ...(guide?.access != null ? [accessText[guide.access] ?? guide.access] : []),
    ...(guide?.doorLabel != null ? [`Door: ${guide.doorLabel}`] : []),
    ...(guide?.steps.map((step, i) => `${i + 1}. ${step}`) ?? []),
    ...(guide?.stepFree === true ? ['Step-free from that door.'] : []),
    ...(guide?.stepFree === false ? ['Stairs between that door and the room.'] : []),
    ...(guide?.elevator != null ? [`Elevator: ${guide.elevator}`] : []),
    ...(guide === null && roomPoint !== null && target !== null && !target.point.equals(roomPoint) ? [fromDoor(target.point, roomPoint)] : []),
  ];
  return (
    <Card style={styles.door}>
      <View style={styles.row}>
        <Icon name="door" size={20} color={c.labelPrimary} />
        <Text accessibilityRole="header" style={[type.headline, styles.grow]}>
          Getting to the room
        </Text>
      </View>
      {guide?.note != null ? <Text style={[type.subhead, styles.strong]}>{guide.note}</Text> : null}
      {lines.map((line, i) => (
        <Text key={i} style={type.subhead}>
          {line}
        </Text>
      ))}
      {place.roomKnown === false ? (
        <View style={styles.row}>
          <Icon name="warn" size={20} color={c.warning} />
          <Text style={[type.subhead, styles.grow]}>This room is not on the building&apos;s list, so the pin marks the building.</Text>
        </View>
      ) : (
        <Text style={type.footnote} color="labelSecondary">
          {guide === null ? 'Not checked on foot yet.' : checkedText(guide)}
        </Text>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  page: { paddingHorizontal: space.sm, gap: space.sm },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.xs, marginStart: -space.xs },
  top: { alignItems: 'flex-start' },
  grow: { flex: 1 },
  strong: { fontWeight: '600' },
  facts: { gap: space.xs },
  fact: { flexDirection: 'row', gap: space.sm },
  factLabel: { width: 112 },
  door: { padding: space.sm, gap: space.xs },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.xs },
});
