import { useState, type ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useServices, useStore } from '@/app-services';
import { useAnnouncement } from '@/components/announcement';
import { TextButton } from '@/components/buttons';
import { ListTile, SwitchListTile, UnderlineDropdown } from '@/components/fields';
import { useFloatingBarInset } from '@/components/floating-bar';
import { Icon } from '@/components/icon';
import { Divider, GroupCard, LargeTitleHeader } from '@/components/surfaces';
import { Text } from '@/components/text';
import { activityOn, participantCode } from '@/features/activity/activity';
import { valueOf } from '@/lib/async-value';
import { space } from '@/theme/scale';
import { useTheme } from '@/theme/use-theme';

const leadOptions = [
  { value: 0, label: 'At the start' },
  { value: 5, label: '5 min' },
  { value: 10, label: '10 min' },
  { value: 15, label: '15 min' },
  { value: 30, label: '30 min' },
] as const;

export function SettingsScreen() {
  const s = useServices();
  const { colors: c } = useTheme();
  const inset = useFloatingBarInset();
  const settings = useStore(s.settings);
  const planProblem = valueOf(useStore(s.reminders)) ?? null;
  const activity = useStore(s.activity);
  const home = s.housing().byId(useStore(s.home));
  const counting = s.activity.available;
  const buses = s.transit !== null;
  const code = participantCode(activity);
  const [reminderMessage, setReminderMessage] = useState<string | null>(null);

  const setReminders = async (on: boolean) => {
    if (on) {
      const allowed = await s.scheduler.requestPermission();
      if (!allowed) {
        setReminderMessage("Notifications are blocked for this app. Allow them in the phone's settings.");
        return;
      }
    }
    setReminderMessage(null);
    await s.settings.setRemindersOn(on);
  };

  const sendTest = () =>
    s.scheduler.show({
      stage: 'class',
      key: 'test',
      inSeconds: 0,
      title: 'XYZ 10 Lecture in 10 min (test)',
      body: 'This is what a class reminder looks like.',
    });

  const problem = reminderMessage ?? planProblem;
  useAnnouncement(problem);
  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.screen}>
      <ScrollView contentContainerStyle={[styles.list, { paddingBottom: space.md + inset }]}>
        <LargeTitleHeader title="Settings" />
        <View style={styles.gapSm} />
        <GroupCard>
          <SwitchListTile
            contentPadding={0}
            title="Class reminders"
            subtitle={
              'A notification before each class over the next week, even if the app is closed. They are planned ' +
              'whenever the app opens, so open it at least once a week.'
            }
            value={settings.remindersOn}
            onValueChange={(on) => void setReminders(on)}
          />
          {problem !== null ? (
            <Text accessibilityLiveRegion="polite" style={[styles.problem, { color: c.statusLateFill }]}>
              {problem}
            </Text>
          ) : null}
          {settings.remindersOn ? (
            <View style={styles.start}>
              <TextButton label="Send a test notification" icon="notifications_active_outlined" onPress={() => void sendTest()} />
            </View>
          ) : null}
          <Divider />
          <Text variant="titleMedium">Remind me before class</Text>
          <Text>How long before a class starts the reminder comes.</Text>
          <UnderlineDropdown
            accessibilityLabel="Remind me before class"
            value={settings.remindLeadMinutes}
            options={leadOptions}
            onChange={(minutes) => void s.settings.setRemindLead(minutes)}
          />
        </GroupCard>
        <View style={styles.gapMd} />
        <GroupCard>
          <ListTile
            contentPadding={0}
            leading={<Icon name="home_outlined" color={c.labelSecondary} />}
            title="Home"
            subtitle={
              home === null
                ? 'Not set. Search your dorm or apartment on the map, then tap Set as home.'
                : `${home.name}. The map and Today offer the walk home.`
            }
            trailing={home === null ? undefined : <TextButton label="Remove" onPress={() => void s.home.set(null)} />}
          />
        </GroupCard>
        <View style={styles.gapMd} />
        <Text accessibilityRole="header" variant="titleMedium">
          Your data
        </Text>
        <Line>
          {counting || buses
            ? 'Your schedule is saved only on this phone. There is no account.'
            : 'Your schedule is saved only on this phone. There is no account and no server.'}
        </Line>
        <Line>The app never asks for your location. Walk there hands the destination to your maps app, which finds where you are.</Line>
        <Line>When you read a schedule from a picture, the phone reads it and the picture goes nowhere.</Line>
        <Line>
          The map downloads its tiles from OpenFreeMap (tiles.openfreemap.org) and its hill shading from Terrain Tiles on Amazon
          (s3.amazonaws.com). Both see the area you look at and your network address.
        </Line>
        {buses ? (
          <Line>
            Bus times come from the Classmap bus service. It sees which stop you open and your network address, never your schedule or
            location. Feedback on a room sends the room and your note, without your name.
          </Line>
        ) : null}
        {counting ? (
          <>
            <SwitchListTile
              contentPadding={0}
              title="Count my weekly use"
              subtitle={
                'Off unless you turn it on. Once a week, after you find a room or open a class on the map, ' +
                'the phone sends a random id and the week, nothing else: no schedule, searches, location or name. ' +
                'Turning it off deletes what was sent.'
              }
              value={activityOn(activity)}
              onValueChange={(on) => void s.activity.setOn(on)}
            />
            {code !== null ? <Line>Participant code: {code}</Line> : null}
          </>
        ) : null}
        <Divider style={styles.wideDivider} />
        <Text accessibilityRole="header" variant="titleMedium">
          About the data
        </Text>
        <Line>
          Not affiliated with or endorsed by UC Santa Cruz. Room names and positions come from the public UCSC classroom
          directory and campus map; building outlines and doors are © OpenStreetMap contributors (ODbL). A pin can be wrong:
          check the room number on your schedule.
        </Line>
        {buses ? <Line>Bus stops and times are open data from Santa Cruz METRO (CC BY 4.0), which does not endorse this app.</Line> : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function Line({ children }: { children: ReactNode }) {
  return <Text style={styles.line}>{children}</Text>;
}

const styles = StyleSheet.create({
  screen: { flex: 1 },
  list: { paddingHorizontal: space.md, paddingTop: space.xs },
  gapSm: { height: space.sm },
  gapMd: { height: space.md },
  problem: { paddingBottom: space.xs },
  start: { alignItems: 'flex-start' },
  line: { paddingTop: 6 },
  wideDivider: { marginVertical: 15.5 },
});
