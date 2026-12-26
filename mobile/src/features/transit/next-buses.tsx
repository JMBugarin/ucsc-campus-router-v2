import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { LinearProgress } from '@/components/progress';
import { RoleChip, StatusBanner } from '@/components/surfaces';
import { Text } from '@/components/text';
import { clock12 } from '@/lib/format';
import { pacificTime } from '@/lib/time/pacific';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';

import { awayText, boardOf, type Bus } from './departures';
import { useDepartures } from './use-departures';

const stateText: Record<Bus['state'], string> = { live: 'Live', old: 'Not updated lately', scheduled: 'Scheduled' };

/** The next buses at a stop. It says which times are live, and says so when none are. */
export function NextBuses({ stops }: { stops: readonly string[] }) {
  const { state, retry } = useDepartures(stops);
  if (state.kind === 'loading') {
    return (
      <View accessible accessibilityLabel="Loading the next buses">
        <LinearProgress />
      </View>
    );
  }
  if (state.kind === 'failed') {
    return (
      <StatusBanner
        kind="offline"
        title="Can't load bus times"
        body="The bus service didn't answer. The app keeps trying."
        actionLabel="Try again"
        onAction={retry}
      />
    );
  }
  const now = Math.floor(state.now / 1000);
  const { buses, freshness } = boardOf(state.platforms, now);
  return (
    <View style={styles.list}>
      {freshness !== 'fresh' ? (
        <StatusBanner
          kind="stale"
          title={freshness === 'stale' ? "Live times aren't updating" : 'No live times right now'}
          body="A bus may come earlier or later than its scheduled time."
        />
      ) : null}
      {buses.length === 0 ? <Text>No more buses are scheduled from this stop today.</Text> : null}
      {buses.map((bus) => (
        <BusRow key={bus.key} bus={bus} now={now} />
      ))}
      {freshness === 'fresh' && buses.length > 0 && buses.every((b) => b.state === 'scheduled') ? (
        <Text style={type.footnote} color="labelSecondary">
          METRO isn&apos;t tracking these buses yet.
        </Text>
      ) : null}
      <Text style={type.footnote} color="labelSecondary">
        Campus shuttles aren&apos;t listed here.
      </Text>
    </View>
  );
}

/** The minutes sit at the end of the row, or beside the route once the text is too large for three columns. */
function BusRow({ bus, now }: { bus: Bus; now: number }) {
  const { fontScale } = useWindowDimensions();
  const at = pacificTime(bus.time * 1000);
  const clock = clock12(at.hour, at.minute);
  const away = awayText(bus.time, now);
  const sign = bus.sign ?? 'Destination unknown';
  const route = (
    <View style={styles.route}>
      <RoleChip label={bus.route ?? 'Bus'} />
    </View>
  );
  const minutes = <Text style={[type.headline, styles.away]}>{away}</Text>;
  const words = (
    <>
      <Text style={[type.subhead, styles.strong]}>{sign}</Text>
      <Text style={type.footnote} color="labelSecondary">
        {`${clock} · ${stateText[bus.state]}`}
      </Text>
    </>
  );
  return (
    <View accessible accessibilityLabel={`Route ${bus.route ?? 'unknown'}, ${sign}, ${away}, ${clock}, ${stateText[bus.state]}`}>
      {fontScale > 1.5 ? (
        <>
          <View style={styles.row}>
            {route}
            {minutes}
          </View>
          {words}
        </>
      ) : (
        <View style={styles.row}>
          {route}
          <View style={styles.grow}>{words}</View>
          {minutes}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  list: { gap: space.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  route: { minWidth: 48, flexDirection: 'row' },
  grow: { flex: 1 },
  strong: { fontWeight: '600' },
  away: { fontVariant: ['tabular-nums'] },
});
