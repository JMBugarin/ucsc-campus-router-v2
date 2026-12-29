import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Dimensions } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FilledButton } from '@/components/buttons';
import { SnackbarHost, useSnackbar, type SnackbarRequest } from '@/components/snackbar';
import { pullDown } from '@/test/pull-down';
import { announced } from '@/test/voice-over';

const message = 'Skipped XYZ 10 Lecture on Mon, Oct 12.';
const action = { label: 'Undo', onPress: jest.fn() };

function Show({ request }: { request: SnackbarRequest }) {
  const snackbar = useSnackbar();
  return <FilledButton label="Show" onPress={() => snackbar.show(request)} />;
}

async function showing(request: Partial<SnackbarRequest>, side = 0) {
  const metrics = { frame: { x: 0, y: 0, width: 375, height: 667 }, insets: { top: 20, left: side, right: side, bottom: 0 } };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <SnackbarHost>
        <Show request={{ message, ...request }} />
      </SnackbarHost>
    </SafeAreaProvider>,
  );
  await fireEvent.press(screen.getByText('Show'));
  expect(screen.getByText(message)).toBeOnTheScreen();
  expect(announced()).toBe(message);
}

const bar = () => screen.container.queryAll((n) => n.props.onAccessibilityEscape !== undefined)[0]!;

const pass = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

const pull = (points: number, ms: number) => pullDown(screen.getByText(message), points, ms);

beforeEach(() => {
  jest.useFakeTimers();
  action.onPress.mockClear();
});
afterEach(() => jest.useRealTimers());

it('goes after four seconds, or after the time the screen asks for', async () => {
  await showing({});
  await pass(3900);
  expect(screen.getByText(message)).toBeOnTheScreen();
  await pass(200);
  expect(screen.queryByText(message)).toBeNull();

  await screen.unmount();
  await showing({ durationMs: 8000 });
  await pass(7900);
  expect(screen.getByText(message)).toBeOnTheScreen();
  await pass(200);
  expect(screen.queryByText(message)).toBeNull();
});

it('stays while it offers Undo, until the button is used', async () => {
  await showing({ action });
  await pass(60_000);
  await fireEvent.press(screen.getByText('Undo'));
  expect(action.onPress).toHaveBeenCalledTimes(1);
  expect(screen.queryByText(message)).toBeNull();
});

it.each([[1, 'row'], [2, 'column']] as const)('puts Undo where %ix text leaves the message its width', async (fontScale, flexDirection) => {
  const [window, size] = [Dimensions.get('window'), Dimensions.get('screen')];
  await act(async () => Dimensions.set({ window: { ...window, fontScale }, screen: size }));
  await showing({ action });
  expect(screen.getByText(message).parent).toHaveStyle({ flexDirection });
  await act(async () => Dimensions.set({ window, screen: size }));
});

it('goes with a long or a quick swipe down, not with a short pull', async () => {
  await showing({ action });
  await pull(20, 200);
  await pass(200);
  expect(screen.getByText(message)).toBeOnTheScreen();
  await pull(40, 400);
  expect(screen.queryByText(message)).toBeNull();

  await fireEvent.press(screen.getByText('Show'));
  await pull(20, 20);
  expect(screen.queryByText(message)).toBeNull();
});

it('goes with the escape gesture of a screen reader', async () => {
  await showing({ action });
  await fireEvent(bar(), 'accessibilityEscape');
  expect(screen.queryByText(message)).toBeNull();
});

it.each([message, 'Undo'])('has an action on "%s" for a screen reader without that gesture, which keeps the change', async (text) => {
  await showing({ action });
  const focused = text === message ? screen.getByText(text) : screen.getByRole('button', { name: text });
  expect(focused.props.accessibilityActions).toEqual([{ name: 'dismiss', label: 'Dismiss' }]);
  await fireEvent(focused, 'accessibilityAction', { nativeEvent: { actionName: 'dismiss' } });
  expect(screen.queryByText(message)).toBeNull();
  expect(action.onPress).not.toHaveBeenCalled();
});

it('stays clear of the camera beside a phone in landscape', async () => {
  await showing({}, 62);
  expect(bar()).toHaveStyle({ left: 78, right: 78 });
});
