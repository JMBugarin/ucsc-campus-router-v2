import { fireEvent, render, screen } from '@testing-library/react-native';

import { ServicesProvider } from '@/app-services';
import { TestRig } from '@/test/rig';

import { HoursCard } from './hours-card';

it('expands the week and links to the menu and source', async () => {
  const rig = new TestRig();
  await render(<ServicesProvider services={rig.appServices()}><HoursCard id="university-center-cafe" /></ServicesProvider>);
  expect(screen.getByRole('link', { name: /Hours from UCSC Dining/ })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Menu' })).toBeOnTheScreen();
  expect(screen.queryByText(/Sunday/)).toBeNull();
  await fireEvent.press(screen.getByText('Show week'));
  expect(screen.getByText(/Sunday/)).toBeOnTheScreen();
});
