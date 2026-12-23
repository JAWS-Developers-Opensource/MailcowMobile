import React, { useEffect, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { DateField } from '../../components/DateField';
import { FormFooter } from '../../components/FormFooter';
import { Button, Choices, Dialog, Empty, ErrorBanner, Fab, Field, Icon, Screen, Segment, Txt } from '../../components/ui';
import { Radius } from '../../constants/Colors';
import { useAction } from '../../hooks/useAction';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useI18n } from '../../i18n';
import { useAuthStore } from '../../store/authStore';
import { useTasksStore } from '../../store/tasksStore';
import type { Task, TaskFields, TaskPriority } from '../../types';
import { dayKey, fromDayKey } from '../../utils/dates';

type Filter = 'active' | 'all' | 'completed';
const closed = (task: Task) => task.status === 'completed' || task.status === 'cancelled';
const fieldsOf = ({ title, description, dueDate, priority, status }: Task): TaskFields => ({ title, description, dueDate, priority, status });

export default function TasksScreen() {
  const colors = useThemeColors();
  const { t, language } = useI18n();
  const accountId = useAuthStore((s) => s.account?.id);
  const { items, collections, isLoading, error } = useTasksStore();
  const { refresh, update } = useTasksStore.getState();
  const { busy, run } = useAction();
  const [filter, setFilter] = useState<Filter>('active');
  const [form, setForm] = useState<{ task?: Task } | null>(null);

  useEffect(() => {
    if (accountId) void refresh();
  }, [accountId, refresh]);

  const today = dayKey(new Date());
  const shown = items.filter((task) => filter === 'all' || closed(task) === (filter === 'completed'));

  return (
    <Screen
      title={t('tasks')}
      toolbar={
        <Segment<Filter>
          options={[
            { value: 'active', label: t('active') },
            { value: 'all', label: t('all') },
            { value: 'completed', label: t('completed') },
          ]}
          value={filter}
          onChange={setFilter}
        />
      }
    >
      <ErrorBanner message={error} onRetry={() => void refresh()} />
      <FlatList
        data={shown}
        keyExtractor={(task) => task.resource.url + task.id}
        contentContainerStyle={{ paddingTop: 6, paddingBottom: 96 }}
        refreshControl={<RefreshControl refreshing={isLoading} onRefresh={() => void refresh()} tintColor={colors.text2} />}
        ListEmptyComponent={isLoading || error ? null : <Empty title={t('noTasks')} />}
        renderItem={({ item: task }) => {
          const done = task.status === 'completed';
          const editable = collections.find((c) => c.url === task.resource.collectionUrl)?.canEdit;
          return (
            <View style={styles.row}>
              <Pressable
                accessibilityRole="checkbox"
                accessibilityState={{ checked: done, disabled: busy || !editable }}
                accessibilityLabel={task.title}
                disabled={busy || !editable}
                onPress={() => void run(() => update(task, { ...fieldsOf(task), status: done ? 'needs-action' : 'completed' }))}
                style={styles.check}
              >
                <View style={[styles.box, { borderColor: done ? colors.accent : colors.lineStrong }, done && { backgroundColor: colors.accent }]}>
                  {done ? <Icon name="check" size={15} color={colors.onAccent} /> : null}
                </View>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setForm({ task })}
                style={({ pressed }) => [styles.task, pressed && { backgroundColor: colors.wash }]}
              >
                <Txt
                  weight="medium"
                  numberOfLines={2}
                  color={closed(task) ? colors.text2 : colors.text}
                  style={closed(task) && { textDecorationLine: 'line-through' }}
                >
                  {task.title || '—'}
                </Txt>
                <View style={{ flexDirection: 'row', gap: 10 }}>
                  {task.dueDate ? (
                    <Txt size={13} color={!closed(task) && task.dueDate < today ? colors.danger : colors.text2}>
                      {new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(fromDayKey(task.dueDate))}
                    </Txt>
                  ) : null}
                  {task.priority !== 'none' ? (
                    <Txt size={13} weight="semibold" color={task.priority === 'high' ? colors.danger : colors.text2}>
                      {t(task.priority)}
                    </Txt>
                  ) : null}
                </View>
              </Pressable>
            </View>
          );
        }}
      />
      <Fab icon="plus" label={t('newTask')} onPress={() => setForm({})} />
      {form ? <TaskForm task={form.task} onClose={() => setForm(null)} /> : null}
    </Screen>
  );
}

function TaskForm({ task, onClose }: { task?: Task; onClose: () => void }) {
  const colors = useThemeColors();
  const { t } = useI18n();
  const { busy, run } = useAction();
  const { collections, create, update, remove } = useTasksStore.getState();
  const writable = collections.filter((c) => c.canCreate);
  const own = collections.find((c) => c.url === task?.resource.collectionUrl);
  const [fields, setFields] = useState<TaskFields>(() => (task ? fieldsOf(task) : { title: '', priority: 'none', status: 'needs-action' }));
  const [listUrl, setListUrl] = useState(writable[0]?.url ?? '');
  const [error, setError] = useState('');
  const change = (changes: Partial<TaskFields>) => setFields((f) => ({ ...f, ...changes }));
  const finish = (action: () => Promise<void>) => void run(action).then((ok) => ok && onClose());

  const submit = () => {
    const list = writable.find((c) => c.url === listUrl);
    if (!fields.title.trim()) setError(t('titleRequired'));
    else if (task) finish(() => update(task, fields));
    else if (!list) setError(t('noCollection'));
    else finish(() => create(list, fields));
  };

  return (
    <Dialog
      visible
      title={t(task ? 'editTask' : 'newTask')}
      onClose={() => !busy && onClose()}
      footer={
        task && !own?.canEdit ? null : (
          <FormFooter
            busy={busy}
            onSave={submit}
            onDelete={
              task && own?.canDelete
                ? () =>
                    Alert.alert(t('deleteQuestion'), task.title, [
                      { text: t('cancel'), style: 'cancel' },
                      { text: t('delete'), style: 'destructive', onPress: () => finish(() => remove(task)) },
                    ])
                : undefined
            }
          />
        )
      }
    >
      <Field label={t('title')} value={fields.title} onChangeText={(title) => change({ title })} />
      <Field label={t('description')} value={fields.description ?? ''} onChangeText={(description) => change({ description })} multiline />
      {fields.dueDate ? (
        <View>
          <DateField label={t('dueDate')} value={fromDayKey(fields.dueDate)} onChange={(date) => change({ dueDate: dayKey(date) })} />
          <Button title={t('noDate')} kind="secondary" icon="x" onPress={() => change({ dueDate: undefined })} />
        </View>
      ) : (
        <Button title={t('dueDate')} kind="secondary" icon="calendar" onPress={() => change({ dueDate: dayKey(new Date()) })} />
      )}
      <Choices<TaskPriority>
        label={t('priority')}
        options={(['none', 'low', 'medium', 'high'] as const).map((value) => ({ value, label: t(value) }))}
        value={fields.priority}
        onChange={(priority) => change({ priority })}
      />
      {!task && writable.length > 1 ? (
        <Choices label={t('list')} options={writable.map((c) => ({ value: c.url, label: c.name }))} value={listUrl} onChange={setListUrl} />
      ) : null}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', marginHorizontal: 6 },
  check: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  box: { width: 24, height: 24, borderRadius: 8, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  task: { flex: 1, minHeight: 56, justifyContent: 'center', borderRadius: Radius.row, paddingHorizontal: 8, paddingVertical: 8 },
});
