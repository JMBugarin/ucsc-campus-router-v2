import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { FilledButton } from '@/components/buttons';
import { SnackbarHost, useSnackbar, type SnackbarRequest } from '@/components/snackbar';

const message = 'Skipped XYZ 10 Lecture on Mon, Oct 12.';
const action = { label: 'Undo', onPress: jest.fn() };

function Show({ request }: { request: SnackbarRequest }) {
  const snackbar = useSnackbar();
  return <FilledButton label="Show" onPress={() => snackbar.show(request)} />;
}

async function showing(request: Partial<SnackbarRequest>) {
  const metrics = { frame: { x: 0, y: 0, width: 375, height: 667 }, insets: { top: 20, left: 0, right: 0, bottom: 0 } };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <SnackbarHost>
        <Show request={{ message, ...request }} />
      </SnackbarHost>
    </SafeAreaProvider>,
  );
  await fireEvent.press(screen.getByText('Show'));
  expect(screen.getByText(message)).toBeOnTheScreen();
}

const pass = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

/** One finger that moved from [from] to [to] in [ms], as the native touch system reports it. */
const finger = (from: number, to: number, ms: number) => ({
  nativeEvent: { touches: [{}] },
  touchHistory: {
    numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: ms,
    touchBank: [
      {
        touchActive: true,
        startPageX: 0,
        startPageY: from,
        startTimeStamp: 0,
        previousPageX: 0,
        previousPageY: from,
        previousTimeStamp: 0,
        currentPageX: 0,
        currentPageY: to,
        currentTimeStamp: ms,
      },
    ],
  },
});

/** `fireEvent` skips a view that has not claimed the touch, so the handlers are called directly. */
const bar = () => screen.getByText(message).parent!.props;

const pull = (points: number, ms: number) =>
  act(async () => {
    const { onResponderGrant, onResponderMove, onResponderRelease } = bar();
    onResponderGrant(finger(0, 0, 0));
    onResponderMove(finger(0, points, ms));
    onResponderRelease(finger(0, points, ms));
  });

beforeEach(() => jest.useFakeTimers());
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
  await act(async () => bar().onAccessibilityEscape());
  expect(screen.queryByText(message)).toBeNull();
});
