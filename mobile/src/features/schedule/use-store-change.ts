import { useSnackbar } from '@/components/snackbar';

/** Runs a change to the saved classes. If the phone can't store it, a message says so and keeps the change to try again. */
export function useStoreChange(): (change: () => Promise<void>) => Promise<void> {
  const snackbar = useSnackbar();
  const store = async (change: () => Promise<void>): Promise<void> => {
    try {
      await change();
    } catch {
      snackbar.show({
        message: "Couldn't save your classes on this phone.",
        action: { label: 'Try again', onPress: () => void store(change) },
      });
    }
  };
  return store;
}
