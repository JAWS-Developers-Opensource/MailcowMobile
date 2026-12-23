import React from 'react';
import { useI18n, type Key } from '../i18n';
import type { EmailFolder, FolderRole } from '../types';
import { Dialog, MenuItem, type IconName } from './ui';

const ROLES: Record<FolderRole, IconName> = {
  inbox: 'inbox',
  drafts: 'edit-3',
  sent: 'send',
  archive: 'archive',
  junk: 'alert-octagon',
  trash: 'trash-2',
};

export function useFolderName() {
  const { t } = useI18n();
  return (folder?: EmailFolder) => (folder?.role ? t(folder.role as Key) : (folder?.name ?? t('inbox')));
}

export function sortFolders(folders: EmailFolder[]): EmailFolder[] {
  const order = Object.keys(ROLES);
  const rank = (f: EmailFolder) => (f.role ? order.indexOf(f.role) : order.length);
  return [...folders].sort((a, b) => rank(a) - rank(b) || a.path.localeCompare(b.path));
}

export function FolderPicker({ visible, title, folders, selected, onSelect, onClose }: {
  visible: boolean;
  title: string;
  folders: EmailFolder[];
  selected?: string;
  onSelect: (folder: EmailFolder) => void;
  onClose: () => void;
}) {
  const name = useFolderName();
  return (
    <Dialog visible={visible} title={title} onClose={onClose}>
      {sortFolders(folders).map((folder) => (
        <MenuItem
          key={folder.path}
          icon={folder.role ? ROLES[folder.role] : 'folder'}
          label={folder.role ? name(folder) : folder.delimiter ? folder.path.split(folder.delimiter).join(' / ') : folder.path}
          detail={folder.unreadCount ? String(folder.unreadCount) : undefined}
          selected={folder.path === selected}
          onPress={() => onSelect(folder)}
        />
      ))}
    </Dialog>
  );
}
