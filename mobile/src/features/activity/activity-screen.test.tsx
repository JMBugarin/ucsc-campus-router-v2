import { screen } from 'expo-router/testing-library';

import { openApp, tap } from '@/test/app';
import { FakeActivitySender } from '@/test/fakes';
import { TestRig } from '@/test/rig';

describe('the weekly count in Settings', () => {
  it('a build without a server has no counting switch', async () => {
    await openApp(new TestRig(), 'settings');
    expect(screen.queryByText('Count my weekly use')).toBeNull();
    expect(screen.getAllByText(/no account and no server/)).toHaveLength(1);
  });

  it('the switch starts off and shows a participant code once on', async () => {
    const sender = new FakeActivitySender();
    await openApp(new TestRig({ activity: sender }), 'settings');
    const toggle = () => screen.getByRole('switch', { name: /^Count my weekly use/ });
    expect(toggle()).not.toBeChecked();
    expect(screen.queryByText(/Participant code/)).toBeNull();

    await tap(toggle());
    expect(toggle()).toBeChecked();
    expect(screen.getAllByText(/Participant code: /)).toHaveLength(1);
  });
});
