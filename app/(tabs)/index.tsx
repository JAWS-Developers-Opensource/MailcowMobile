import { router } from 'expo-router';
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet } from 'react-native';
import { FolderPicker, useFolderName } from '../../components/MailFolders';
import { MessageRow } from '../../components/MessageRow';
import { Empty, ErrorBanner, Fab, Icon, IconButton, Screen, SearchBar, Segment } from '../../components/ui';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import { useEmailStore } from '../../store/emailStore';
import type { Email, MailSearch } from '../../types';
import { threadMessages } from '../../utils/mail';

type Row = { email: Email; count?: number; nested?: boolean; thread: string };
type Scope = 'text' | 'from' | 'subject';
type Filter = 'all' | 'unread' | 'flagged';

export default function MailScreen() {
  const colors = useThemeColors();
  const { t } = useI18n();
  const folderName = useFolderName();
  const account = useAuthStore((s) => s.account);
  const { folders, emails, selectedFolder, search, isLoading, isLoadingMore, nextBeforeUid, error } = useEmailStore();
  const { loadFolders, refresh, loadMore, selectFolder, setSearch, setSeed } = useEmailStore.getState();
  const [picker, setPicker] = useState(false);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<Scope>('text');
  const [expanded, setExpanded] = useState<string[]>([]);

  const accountId = account?.id;
  useEffect(() => {
    if (!accountId) return;
    setQuery('');
    setExpanded([]);
    const store = useEmailStore.getState();
    void store.loadFolders();
    void store.refresh();
  }, [accountId]);

  const folder = folders.find((f) => f.path === selectedFolder);
  const filter: Filter = search.unread ? 'unread' : search.flagged ? 'flagged' : 'all';
  const searching = !!(search.text || search.from || search.subject);
  const apply = (text: string, nextScope: Scope, nextFilter: Filter) => {
    const next: MailSearch = {};
    if (text.trim()) next[nextScope] = text.trim();
    if (nextFilter !== 'all') next[nextFilter] = true;
    void setSearch(next);
  };

  const rows = useMemo(
    () =>
      threadMessages(emails).flatMap((thread): Row[] => {
        const id = thread[thread.length - 1].id;
        const head: Row = { email: thread[0], thread: id, count: thread.length > 1 ? thread.length : undefined };
        return expanded.includes(id) ? [head, ...thread.slice(1).map((email) => ({ email, nested: true, thread: id }))] : [head];
      }),
    [emails, expanded],
  );

  // An empty page may only mean that this UID range had no match.
  const onlyOlder = !isLoading && !isLoadingMore && !error && !emails.length && !!nextBeforeUid;
  useEffect(() => {
    if (onlyOlder) void loadMore();
  }, [onlyOlder, nextBeforeUid, loadMore]);

  return (
    <Screen
      title={folderName(folder)}
      subtitle={account?.emailAddress}
      left={<IconButton icon="menu" label={t('folders')} onPress={() => setPicker(true)} />}
      toolbar={
        <>
          <SearchBar value={query} onChangeText={setQuery} placeholder={t('searchMail')} onSubmit={(text) => apply(text, scope, filter)} />
          {query || searching ? (
            <Segment<Scope>
              options={[
                { value: 'text', label: t('everywhere') },
                { value: 'from', label: t('from') },
                { value: 'subject', label: t('subject') },
              ]}
              value={scope}
              onChange={(value) => {
                setScope(value);
                if (query.trim()) apply(query, value, filter);
              }}
            />
          ) : null}
          <Segment<Filter>
            options={[
              { value: 'all', label: t('all') },
              { value: 'unread', label: t('unread') },
              { value: 'flagged', label: t('flagged') },
            ]}
            value={filter}
            onChange={(value) => apply(query, scope, value)}
          />
        </>
      }
    >
      <ErrorBanner
        message={error}
        onRetry={() => {
          void loadFolders();
          void refresh();
        }}
      />
      <FlatList
        data={rows}
        keyExtractor={(row) => row.email.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => (
          <MessageRow
            email={item.email}
            outgoing={folder?.role === 'sent' || folder?.role === 'drafts'}
            count={item.count}
            nested={item.nested}
            expanded={expanded.includes(item.thread)}
            onToggle={() =>
              setExpanded((ids) => (ids.includes(item.thread) ? ids.filter((id) => id !== item.thread) : [...ids, item.thread]))
            }
            onPress={() => router.push({ pathname: '/email/[id]', params: { id: item.email.id } })}
          />
        )}
        refreshControl={
          <RefreshControl
            refreshing={isLoading}
            tintColor={colors.text2}
            onRefresh={() => {
              void loadFolders();
              void refresh();
            }}
          />
        }
        onEndReached={() => void loadMore()}
        onEndReachedThreshold={0.5}
        ListEmptyComponent={isLoading || error || nextBeforeUid ? null : <Empty title={t(searching || filter !== 'all' ? 'emptySearch' : 'emptyFolder')} />}
        ListFooterComponent={
          isLoadingMore ? (
            <ActivityIndicator style={{ padding: 16 }} color={colors.text2} />
          ) : nextBeforeUid && !isLoading ? (
            <Pressable accessibilityRole="button" accessibilityLabel={t('more')} onPress={() => void loadMore()} style={styles.more}>
              <Icon name="chevron-down" color={colors.text2} />
            </Pressable>
          ) : null
        }
      />
      <Fab
        icon="edit-2"
        label={t('compose')}
        onPress={() => {
          setSeed({});
          router.push('/email/compose');
        }}
      />
      <FolderPicker
        visible={picker}
        title={t('folders')}
        folders={folders}
        selected={selectedFolder}
        onClose={() => setPicker(false)}
        onSelect={(next) => {
          setPicker(false);
          setQuery('');
          setExpanded([]);
          void selectFolder(next.path);
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  list: { paddingTop: 6, paddingBottom: 96 },
  more: { alignItems: 'center', padding: 14 },
});
