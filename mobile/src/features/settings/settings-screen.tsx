import { useState, type ReactNode } from 'react';
import { StyleSheet, View, useWindowDimensions } from 'react-native';

import { useServices, useStore } from '@/app-services';
import { useAnnouncement } from '@/components/announcement';
import { Problem } from '@/components/banner';
import { OutlinedButton } from '@/components/buttons';
import { SegmentedControl, type Segment } from '@/components/controls';
import { Dropdown } from '@/components/fields';
import { PanelPage } from '@/components/panel';
import { pageWidth } from '@/components/panel-layout';
import { SwitchRow } from '@/components/rows';
import { Divider } from '@/components/surfaces';
import { Text } from '@/components/text';
import { activityOn, participantCode } from '@/features/activity/activity';
import { useChooseHome } from '@/features/navigation/tabs';
import { parkingFile } from '@/features/parking/parking-lots';
import { ParkingPermitSetting } from '@/features/parking/parking-permit-setting';
import { valueOf } from '@/lib/async-value';
import { usePhoneLook } from '@/theme/accessibility';
import { space } from '@/theme/scale';
import { type } from '@/theme/typography';

import { readText } from '../../../../web/src/data/parking';
import type { AppearanceMode } from './settings';
import { useSaveSetting } from './use-save-setting';

const leadOptions = [
  { value: 0, label: 'At the start' },
  { value: 5, label: '5 min' },
  { value: 10, label: '10 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
] as const;

const appearances: readonly Segment<AppearanceMode>[] = [
  { value: 'auto', label: 'Auto' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

const phoneDecides = "Your phone's settings turn this on.";

export function SettingsScreen() {
  const s = useServices();
  const save = useSaveSetting();
  const chooseHome = useChooseHome();
  const phone = usePhoneLook();
  const settings = useStore(s.settings);
  const planProblem = valueOf(useStore(s.reminders)) ?? null;
  const activity = useStore(s.activity);
  const home = s.housing().byId(useStore(s.home));
  const counting = s.activity.available;
  const buses = s.transit !== null;
  const code = participantCode(activity);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);

  const allowed = async () => {
    const yes = await s.scheduler.requestPermission();
    setReminderMessage(yes ? null : "Notifications are blocked for this app. Allow them in the phone's settings.");
    return yes;
  };

  const setReminders = async (on: boolean) => {
    if (on && !(await allowed())) return;
    setReminderMessage(null);
    save(s.settings.setRemindersOn(on));
  };

  const sendTest = async () => {
    if (!(await allowed())) return;
    await s.scheduler.show({
      stage: 'class',
      key: 'test',
      inSeconds: 0,
      title: 'XYZ 10 Lecture in 10 min (test)',
      body: 'This is what a class reminder looks like.',
    });
  };

  const problem = reminderMessage ?? planProblem;
  useAnnouncement(problem);
  return (
    <PanelPage title="Settings">
      <Setting title="Appearance" controlWidth={188}>
        <View style={styles.segments}>
          <SegmentedControl options={appearances} selected={settings.appearance} onSelected={(mode) => save(s.settings.setAppearance(mode))} />
        </View>
      </Setting>
      <Setting
        title="Home"
        controlWidth={115}
        subtitle={
          home === null
            ? 'Not set. Pick your dorm or apartment, then tap Set as home.'
            : `${home.short ?? home.name} · ${home.area}. Your schedule offers the walk home.`
        }>
        {home === null ? (
          <OutlinedButton label="Choose" icon="home" onPress={chooseHome} />
        ) : (
          <OutlinedButton label="Remove" icon="close" onPress={() => save(s.home.set(null))} />
        )}
      </Setting>
      <ParkingPermitSetting />
      <SwitchRow
        title="Reduce motion"
        subtitle={phone.still ? phoneDecides : undefined}
        value={phone.still || settings.reduceMotion}
        onValueChange={phone.still ? null : (on) => save(s.settings.setReduceMotion(on))}
      />
      <SwitchRow
        title="Opaque panels"
        subtitle={phone.glass ? 'More readable in bright sunlight' : phone.supported ? phoneDecides : 'This phone has no glass panels.'}
        value={!phone.glass || settings.opaquePanels}
        onValueChange={phone.glass ? (on) => save(s.settings.setOpaquePanels(on)) : null}
      />
      <Divider style={styles.divider} />
      <SwitchRow
        title="Class reminders"
        subtitle={
          'A notification before each class over the next week, even if the app is closed. They are planned ' +
          'whenever the app opens, so open it at least once a week.'
        }
        value={settings.remindersOn}
        onValueChange={(on) => void setReminders(on)}
      />
      {problem !== null ? (
        <Problem text={problem} style={styles.problem} />
      ) : null}
      {settings.remindersOn ? (
        <View style={styles.start}>
          <OutlinedButton label="Send a test notification" icon="bell" onPress={() => void sendTest()} />
        </View>
      ) : null}
      <Dropdown
        label="Remind me before class"
        value={settings.remindLeadMinutes}
        options={leadOptions}
        onChange={(minutes) => save(s.settings.setRemindLead(minutes))}
      />
      <Text variant="bodySmall" style={styles.line}>How long before a class starts the reminder comes.</Text>
      <Divider style={styles.divider} />
      {counting ? (
        <>
          <SwitchRow
            title="Count my weekly use"
            subtitle={
              'Off unless you turn it on. Once a week, after you find a room or open a class on the map, ' +
              'the phone sends a random id and the week, nothing else: no schedule, searches, location or name. ' +
              'Turning it off deletes what was sent.'
            }
            value={activityOn(activity)}
            onValueChange={(on) => save(s.activity.setOn(on))}
          />
          {code !== null ? <Line>Participant code: {code}</Line> : null}
          <Divider style={styles.divider} />
        </>
      ) : null}
      <Heading>Your data</Heading>
      <Line>
        {counting || buses
          ? 'Your schedule is saved only on this phone. There is no account.'
          : 'Your schedule is saved only on this phone. There is no account and no server.'}
      </Line>
      <Line>Only “My location” asks for your location. The phone plans every route itself and sends your location to nobody. The map does download the area around you, also during a drive: see below. Following stops when you leave the map. A drive goes on in the other tabs and stops when you leave the app.</Line>
      <Line>When you read a schedule from a picture, the phone reads it and the picture goes nowhere.</Line>
      <Line>
        The map downloads its tiles and label fonts from OpenFreeMap (tiles.openfreemap.org) and its hill shading from Terrain
        Tiles on Amazon (s3.amazonaws.com). Both see the area you look at and your network address.
      </Line>
      <Line>
        A drive uses the measured speeds on Highway 1 and part of Highway 17 from Caltrans (pems.dot.ca.gov). It sees your
        network address, never where you go.
      </Line>
      <Line>The page of an e-bike station asks BCycle (gbfs.bcycle.com) how many bikes are there. It sees your network address, never your location.</Line>
      {buses ? (
        <Line>
          Bus times come from the Classmap bus service. It sees which stop you open and your network address, never your schedule or
          location. Feedback on a room sends the room and your note, without your name.
        </Line>
      ) : null}
      <Line>Opening hours come once a day from jmbugarin.github.io. It sees your network address, never your location, searches or schedule.</Line>
      <Heading>Data and credits</Heading>
      <Line>
        The map is OpenFreeMap with OpenMapTiles, and its hill shading comes from Mapzen terrain tiles. Building outlines, doors,
        colleges, most dining locations and some stops and landmarks are © OpenStreetMap contributors (ODbL). Room names and
        positions, homes, the other dining locations and the other landmarks come from the public UCSC classroom directory and campus map.
      </Line>
      <Line>
        {buses ? 'Most bus stops and all bus times' : 'Most bus stops'} are open data from Santa Cruz METRO (CC BY 4.0), which does
        not endorse this app.
      </Line>
      <Line>Parking lots, permits and prices come from UCSC Transportation and Parking Services, read {readText(parkingFile)}.</Line>
      <Line>Streets and paths for bikes and the bike racks are © OpenStreetMap contributors (ODbL). E-bike stations come from Santa Cruz BCycle.</Line>
      <Heading>Limits</Heading>
      <Line>A pin can be wrong: check the room number on your schedule.</Line>
      <Line>Not affiliated with or endorsed by UC Santa Cruz.</Line>
    </PanelPage>
  );
}

/** A setting with a control of [controlWidth] beside it, or under it when large text needs the room. */
function Setting({ title, subtitle, controlWidth, children }: { title: string; subtitle?: string; controlWidth: number; children: ReactNode }) {
  const window = useWindowDimensions();
  const stacked = (controlWidth + (subtitle === undefined ? 120 : 130)) * window.fontScale > pageWidth(window);
  return (
    <View key={String(stacked)} style={[styles.setting, !stacked && styles.beside]}>
      <View style={!stacked && styles.grow}>
        <Text style={[type.body, styles.settingTitle]}>{title}</Text>
        {subtitle === undefined ? null : <Text style={type.subhead} color="labelSecondary">{subtitle}</Text>}
      </View>
      {children}
    </View>
  );
}

const Heading = ({ children }: { children: string }) => <Text accessibilityRole="header" style={[type.headline, styles.heading]}>{children}</Text>;

function Line({ children }: { children: ReactNode }) {
  return <Text style={[type.footnote, styles.line]} color="labelSecondary">{children}</Text>;
}

const styles = StyleSheet.create({
  setting: { gap: space.xs, paddingVertical: space.xs },
  beside: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  segments: { minWidth: 188 },
  grow: { flex: 1 },
  settingTitle: { fontWeight: '600' },
  divider: { marginVertical: space.xs },
  problem: { marginBottom: space.xxs },
  start: { alignItems: 'flex-start' },
  heading: { marginTop: space.md },
  line: { paddingTop: 6 },
});
