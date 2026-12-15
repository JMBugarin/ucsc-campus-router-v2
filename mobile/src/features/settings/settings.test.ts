import { TestRig } from '@/test/rig';

describe('settings', () => {
  it('are remembered', async () => {
    const rig = new TestRig();
    const { settings } = rig.services();
    await settings.setRemindLead(15);
    await settings.setRemindersOn(true);
    expect(settings.state).toEqual({ remindersOn: true, remindLeadMinutes: 15 });

    const again = rig.services();
    expect(again.settings.state).toEqual({ remindersOn: true, remindLeadMinutes: 15 });
  });

  it('the default is a 10 minute reminder, off', () => {
    expect(new TestRig().services().settings.state).toEqual({ remindersOn: false, remindLeadMinutes: 10 });
  });

  it('home is remembered, and forgetting it removes the key', async () => {
    const rig = new TestRig();
    const { home } = rig.services();
    expect(home.state).toBeNull();
    await home.set('college-nine-apartment-building-2');
    expect(rig.services().home.state).toBe('college-nine-apartment-building-2');
    await home.set(null);
    expect(home.state).toBeNull();
    expect(rig.prefs.getString('home_place')).toBeNull();
  });
});
