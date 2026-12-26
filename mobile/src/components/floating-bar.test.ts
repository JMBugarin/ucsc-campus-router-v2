import { floatingBarLayout, tabBarPlacement } from './floating-bar';

it('lifts the tab bar above the keyboard, but leaves it behind one in landscape', () => {
  expect(floatingBarLayout(34, 0, 874)).toEqual(tabBarPlacement(34));
  expect(floatingBarLayout(34, 336, 874)).toEqual({ barBottom: 348, inset: 426 });
  expect(floatingBarLayout(21, 224, 402)).toEqual({ barBottom: 21, inset: 236 });
});
