import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { BottomSheet } from '@/components/overlay';
import { Text } from '@/components/text';
import { pullDown } from '@/test/pull-down';

it('closes a sheet pulled down past half its height or with a fling, not with a short pull', async () => {
  const onDismiss = jest.fn();
  const metrics = { frame: { x: 0, y: 0, width: 375, height: 667 }, insets: { top: 20, left: 0, right: 0, bottom: 0 } };
  await render(
    <SafeAreaProvider initialMetrics={metrics}>
      <BottomSheet label="Sheet" onDismiss={onDismiss}>
        <Text>Edit class</Text>
      </BottomSheet>
    </SafeAreaProvider>,
  );
  const sheet = screen.getByLabelText('Sheet');
  await fireEvent(sheet, 'layout', { nativeEvent: { layout: { height: 300 } } });

  await pullDown(screen.getByText('Edit class'), 140, 1000);
  expect(onDismiss).not.toHaveBeenCalled();
  await pullDown(screen.getByText('Edit class'), 160, 1000);
  expect(onDismiss).toHaveBeenCalledTimes(1);
  await pullDown(screen.getByText('Edit class'), 40, 40);
  expect(onDismiss).toHaveBeenCalledTimes(2);
});
