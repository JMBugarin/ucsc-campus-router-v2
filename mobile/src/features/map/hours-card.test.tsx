import { fireEvent, render, screen } from '@testing-library/react-native';

import { HoursCard } from './hours-card';

it('expands the week and links to the menu and source', async () => {
  await render(<HoursCard id="university-center-cafe" />);
  expect(screen.getByRole('link', { name: /Hours from UCSC Dining/ })).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Menu' })).toBeOnTheScreen();
  expect(screen.queryByText(/Sunday/)).toBeNull();
  await fireEvent.press(screen.getByText('Show week'));
  expect(screen.getByText(/Sunday/)).toBeOnTheScreen();
});
