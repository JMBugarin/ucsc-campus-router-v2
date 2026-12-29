import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { StatusBanner } from '@/components/banner';
import { LinearProgress } from '@/components/progress';
import { Divider } from '@/components/surfaces';
import { Text } from '@/components/text';
import { clock12 } from '@/lib/format';
import { pacificTime } from '@/lib/time/pacific';
import { radii, space } from '@/theme/scale';
import { type } from '@/theme/typography';
import { useTheme } from '@/theme/use-theme';

import { awayText, boardOf, type Bus } from './departures';
import { useDepartures } from './use-departures';

/** A moment in milliseconds since 1970 as campus time. */
const clockAt = (ms: number) => {
  const at = pacificTime(ms);
  return clock12(at.hour, at.minute);
};

const stateText: Record<Bus['state'], string> = { live: 'Live', old: 'Not updated lately', scheduled: 'Scheduled' };

/** The next buses at a stop. It says which times are live, and says so when none are or when it can't ask for new ones. */
export function NextBuses({ stops }: { stops: readonly string[] }) {
  const { answer, failed, now: nowMs, retry } = useDepartures(stops);
  const now = Math.floor(nowMs / 1000);
  const board = answer === null ? null : boardOf(answer.platforms, now);
  if (answer === null || board === null || board.allLeft) {
    return failed ? (
      <StatusBanner
        kind="offline"
        title="Can't load bus times"
        body="The bus service didn't answer. The app keeps trying."
        actionLabel="Try again"
        onAction={retry}
      />
    ) : (
      <View accessible accessibilityLabel="Loading the next buses">
        <LinearProgress />
      </View>
    );
  }
  const { buses, freshness } = board;
  const notLive = freshness === 'stale' ? "Live times aren't updating" : 'No live times right now';
  return (
    <View style={styles.list}>
      {failed ? (
        <StatusBanner
          kind="stale"
          title="Bus times aren't updating"
          body={`The bus service didn't answer. These times are from ${clockAt(answer.at)}.`}
        />
      ) : freshness !== 'fresh' ? (
        <StatusBanner
          kind="stale"
          title={buses.some((b) => b.state === 'live') ? 'Some live times are missing' : notLive}
          body="A bus may come earlier or later than its scheduled time."
        />
      ) : null}
      {buses.length === 0 ? <Text>No more buses are scheduled from this stop today.</Text> : null}
      <View>
        {buses.map((bus, i) => (
          <View key={bus.key}>
            {i > 0 ? <Divider /> : null}
            <BusRow bus={bus} now={now} />
          </View>
        ))}
      </View>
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
  const { colors: c } = useTheme();
  const { fontScale } = useWindowDimensions();
  const clock = clockAt(bus.time * 1000);
  const away = awayText(bus.time, now);
  const sign = bus.sign ?? 'Destination unknown';
  const route = (
    <View style={[styles.route, { backgroundColor: c.accentFill }]}>
      <Text style={[type.subhead, styles.number, { color: c.accentOnFill }]}>{bus.route ?? 'Bus'}</Text>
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
    <View accessible style={styles.bus} accessibilityLabel={`Route ${bus.route ?? 'unknown'}, ${sign}, ${away}, ${clock}, ${stateText[bus.state]}`}>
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
  bus: { minHeight: 52, justifyContent: 'center', paddingVertical: space.xs },
  route: { minWidth: 36, minHeight: 26, paddingHorizontal: 6, borderRadius: radii.tile, alignItems: 'center', justifyContent: 'center' },
  number: { fontWeight: '700' },
  grow: { flex: 1 },
  strong: { fontWeight: '600' },
  away: { fontVariant: ['tabular-nums'] },
});
