import { useSnackbar } from '@/components/snackbar';

export function useSaveSetting() {
  const snackbar = useSnackbar();
  return (write: Promise<void>) => {
    void write.catch(() => snackbar.show({ message: "Couldn't save this on this phone. Try again." }));
  };
}
