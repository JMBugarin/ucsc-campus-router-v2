import { fireEvent } from '@testing-library/react-native';

const touch = (points: number, ms: number) => ({
  nativeEvent: { touches: [{}] },
  touchHistory: {
    numberActiveTouches: 1,
    indexOfSingleActiveTouch: 0,
    mostRecentTimeStamp: ms,
    touchBank: [
      {
        touchActive: true,
        startPageX: 0,
        startPageY: 0,
        startTimeStamp: 0,
        previousPageX: 0,
        previousPageY: 0,
        previousTimeStamp: 0,
        currentPageX: 0,
        currentPageY: points,
        currentTimeStamp: ms,
      },
    ],
  },
});

/**
 * One finger that goes down [points] in [ms]. `fireEvent` skips a view that doesn't claim the touch at its start, as
 * the native host of a `Modal` does.
 */
export async function pullDown(element: Parameters<typeof fireEvent>[0], points: number, ms: number) {
  await fireEvent(element, 'responderGrant', touch(0, 0));
  await fireEvent(element, 'responderMove', touch(points, ms));
  await fireEvent(element, 'responderRelease', touch(points, ms));
}
