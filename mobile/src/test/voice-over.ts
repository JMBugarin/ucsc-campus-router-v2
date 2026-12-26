import { fireEvent, screen } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';

/** VoiceOver's escape gesture. iOS offers it to the views around the focus until one takes it: here, the topmost overlay. */
export const escape = () =>
  fireEvent(screen.container.queryAll((node) => node.props.accessibilityViewIsModal === true).at(-1)!, 'accessibilityEscape');

/** What VoiceOver was last told to say. */
export const announced = () => jest.mocked(AccessibilityInfo.announceForAccessibility).mock.lastCall?.[0];
