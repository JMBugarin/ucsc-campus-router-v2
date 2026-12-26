import { renderHook } from '@testing-library/react-native';
import { AccessibilityInfo, Platform } from 'react-native';

import { useAnnouncement } from '@/components/announcement';

afterEach(() => jest.restoreAllMocks());

it.each([
  ['ios', ['Found 2 classes.', 'Found 1 class.']],
  ['android', []],
] as const)('says a text when it appears or changes, where live regions are silent (%s)', async (os, said) => {
  jest.replaceProperty(Platform, 'OS', os);
  const say = jest.mocked(AccessibilityInfo.announceForAccessibility);
  say.mockClear();
  const { rerender } = await renderHook(useAnnouncement, { initialProps: null as string | null });
  for (const text of ['Found 2 classes.', 'Found 2 classes.', 'Found 1 class.', null]) await rerender(text);
  expect(say.mock.calls.flat()).toEqual(said);
});
