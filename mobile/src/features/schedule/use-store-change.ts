import { useSnackbar } from '@/components/snackbar';

/** Runs a change to the saved classes. If the phone can't store it, a message says so and keeps the change to try again. */
export function useStoreChange(): <T>(change: () => Promise<T>) => Promise<T | undefined> {
  const snackbar = useSnackbar();
  const store = async <T>(change: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await change();
    } catch {
      snackbar.show({
        message: "Couldn't save your classes on this phone.",
        action: { label: 'Try again', onPress: () => void store(change) },
      });
      return undefined;
    }
  };
  return store;
}
