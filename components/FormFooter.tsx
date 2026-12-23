import React from 'react';
import { useI18n } from '../i18n';
import { Button } from './ui';

export function FormFooter({ busy, onSave, onDelete }: { busy: boolean; onSave: () => void; onDelete?: () => void }) {
  const { t } = useI18n();
  return (
    <>
      {onDelete ? <Button title={t('delete')} kind="danger" icon="trash-2" disabled={busy} onPress={onDelete} /> : null}
      <Button title={t('save')} busy={busy} onPress={onSave} style={{ flex: 1 }} />
    </>
  );
}
