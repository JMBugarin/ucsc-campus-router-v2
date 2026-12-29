import { TestRig } from '@/test/rig';

describe('settings', () => {
  it('are remembered', async () => {
    const rig = new TestRig();
    const { settings } = rig.services();
    await settings.setRemindLead(15);
    await settings.setRemindersOn(true);
    await settings.setAppearance('dark');
    await settings.setOpaquePanels(true);
    await settings.setReduceMotion(true);
    const changed = { remindersOn: true, remindLeadMinutes: 15, appearance: 'dark', opaquePanels: true, reduceMotion: true };
    expect(settings.state).toEqual(changed);
    expect(rig.services().settings.state).toEqual(changed);
  });

  it('the default is a 10 minute reminder, off, and the look of the phone', () => {
    const start = { remindersOn: false, remindLeadMinutes: 10, appearance: 'auto', opaquePanels: false, reduceMotion: false };
    expect(new TestRig().services().settings.state).toEqual(start);
    expect(new TestRig({ prefs: { appearance: 'sepia' } }).services().settings.state).toEqual(start);
  });

  it.each<Record<string, string | number>>([{ appearance: 1 }, { opaque_panels: 'yes' }, { reduce_motion: 1 }])('a damaged %p counts as none', (prefs) => {
    expect(new TestRig({ prefs }).services().settings.state).toMatchObject({ appearance: 'auto', opaquePanels: false, reduceMotion: false });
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
