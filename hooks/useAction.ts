import { useCallback, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { useI18n } from '../i18n';

/** Run one user action at a time and report its failure. Resolves to whether it succeeded. */
export function useAction() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const title = t('error');
  const run = useCallback(
    async (action: () => Promise<unknown>): Promise<boolean> => {
      if (running.current) return false;
      running.current = true;
      setBusy(true);
      try {
        await action();
        return true;
      } catch (error) {
        Alert.alert(title, error instanceof Error ? error.message : String(error));
        return false;
      } finally {
        running.current = false;
        setBusy(false);
      }
    },
    [title],
  );
  return { busy, run };
}
