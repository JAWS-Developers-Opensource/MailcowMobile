import React, { useEffect, useMemo, useState } from 'react';
import { Alert, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { EventForm } from '../../components/EventForm';
import { Button, Dialog, Empty, ErrorBanner, Fab, Icon, IconButton, Screen, Segment, Txt } from '../../components/ui';
import { Radius } from '../../constants/Colors';
import { useAction } from '../../hooks/useAction';
import { useThemeColors } from '../../hooks/useThemeColors';
import { useI18n } from '../../i18n';
import { DEFAULT_CALENDAR_COLOR } from '../../services/caldav';
import { useAuthStore } from '../../store/authStore';
import { useCalendarStore } from '../../store/calendarStore';
import type { CalendarEvent, Participation } from '../../types';
import { addDays, dayKey, eventDays, fromDayKey, monthGrid } from '../../utils/dates';

export default function CalendarScreen() {
  const colors = useThemeColors();
  const { t, language } = useI18n();
  const accountId = useAuthStore((s) => s.account?.id);
  const { calendars, hidden, events, month, skipped, isLoading, error } = useCalendarStore();
  const { refresh, setMonth, toggleCalendar } = useCalendarStore.getState();
  const [selected, setSelected] = useState(() => dayKey(new Date()));
  const [details, setDetails] = useState<CalendarEvent | null>(null);
  const [form, setForm] = useState<{ event?: CalendarEvent; series?: boolean } | null>(null);

  useEffect(() => {
    if (accountId) void refresh();
  }, [accountId, refresh]);

  const today = dayKey(new Date());
  const shown = new Date(month);
  const byDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const event of events) {
      if (hidden.includes(event.resource.collectionUrl)) continue;
      for (const day of eventDays(event.startMs, event.endMs)) map.set(day, [...(map.get(day) ?? []), event]);
    }
    return map;
  }, [events, hidden]);

  const grid = monthGrid(shown);
  const go = (offset: number) => {
    const next = new Date(shown.getFullYear(), shown.getMonth() + offset, 1);
    setSelected(dayKey(next));
    void setMonth(next);
  };
  const time = (ms: number) => new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(ms);
  const dayEvents = byDay.get(selected) ?? [];

  return (
    <Screen
      title={new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' }).format(shown).replace(/^./, (c) => c.toUpperCase())}
      actions={
        <>
          <IconButton icon="chevron-left" label={t('previousMonth')} onPress={() => go(-1)} />
          <IconButton
            icon="calendar"
            label={t('today')}
            onPress={() => {
              setSelected(today);
              void setMonth(new Date());
            }}
          />
          <IconButton icon="chevron-right" label={t('nextMonth')} onPress={() => go(1)} />
        </>
      }
    >
      <ErrorBanner message={error} onRetry={() => void refresh()} />
      <ScrollView
        contentContainerStyle={{ paddingBottom: 96 }}
        refreshControl={<RefreshControl refreshing={isLoading} onRefresh={() => void refresh()} tintColor={colors.text2} />}
      >
        <View style={styles.grid}>
          {grid.slice(0, 7).map((day) => (
            <Txt key={day.getDay()} size={12} weight="semibold" color={colors.text2} style={styles.weekday}>
              {new Intl.DateTimeFormat(language, { weekday: 'short' }).format(day)}
            </Txt>
          ))}
          {grid.map((day) => {
            const key = dayKey(day);
            const items = byDay.get(key) ?? [];
            const isToday = key === today;
            return (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityState={{ selected: key === selected }}
                accessibilityLabel={`${new Intl.DateTimeFormat(language, { dateStyle: 'full' }).format(day)}, ${items.length}`}
                onPress={() => setSelected(key)}
                style={[styles.day, key === selected && { backgroundColor: colors.wash }]}
              >
                <View style={[styles.dayNumber, isToday && { backgroundColor: colors.accent }]}>
                  <Txt
                    size={14}
                    weight={isToday ? 'bold' : 'medium'}
                    color={isToday ? colors.onAccent : day.getMonth() === shown.getMonth() ? colors.text : colors.lineStrong}
                  >
                    {day.getDate()}
                  </Txt>
                </View>
                <View style={styles.dots}>
                  {items.slice(0, 3).map((event) => (
                    <View key={event.id} style={[styles.dot, { backgroundColor: event.color }]} />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </View>

        {calendars.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.calendars}>
            {calendars.map((calendar) => {
              const visible = !hidden.includes(calendar.url);
              return (
                <Pressable
                  key={calendar.url}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: visible }}
                  onPress={() => toggleCalendar(calendar.url)}
                  style={[styles.calendar, { backgroundColor: colors.surface3, opacity: visible ? 1 : 0.55 }]}
                >
                  <View
                    style={[
                      styles.swatch,
                      { borderColor: calendar.color ?? DEFAULT_CALENDAR_COLOR },
                      visible && { backgroundColor: calendar.color ?? DEFAULT_CALENDAR_COLOR },
                    ]}
                  />
                  <Txt size={13} weight="medium">
                    {calendar.name}
                  </Txt>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        <View style={[styles.agenda, { borderTopColor: colors.line }]}>
          <Txt weight="semibold" size={16} accessibilityRole="header">
            {new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' }).format(fromDayKey(selected))}
          </Txt>
          {dayEvents.map((event) => (
            <Pressable
              key={event.id}
              accessibilityRole="button"
              onPress={() => setDetails(event)}
              style={({ pressed }) => [styles.event, { backgroundColor: pressed ? colors.surface3 : colors.surface2, borderLeftColor: event.color }]}
            >
              <Txt weight="semibold" numberOfLines={2} style={event.participation === 'DECLINED' && { textDecorationLine: 'line-through' }}>
                {event.title || '—'}
              </Txt>
              <Txt size={13} color={colors.text2} numberOfLines={1}>
                {event.allDay ? t('allDay') : `${time(event.startMs)} – ${time(event.endMs)}`}
                {event.location ? ` · ${event.location}` : ''}
              </Txt>
            </Pressable>
          ))}
          {!dayEvents.length && !isLoading && !error ? <Empty title={t('noEvents')} /> : null}
          {skipped ? (
            <Txt size={13} color={colors.danger}>
              {t('skippedEvents')}
            </Txt>
          ) : null}
        </View>
      </ScrollView>
      <Fab icon="plus" label={t('newEvent')} onPress={() => setForm({})} />
      {details ? (
        <EventDetails
          event={details}
          onClose={() => setDetails(null)}
          onEdit={(series) => {
            setForm({ event: details, series });
            setDetails(null);
          }}
        />
      ) : null}
      {form ? <EventForm {...form} day={selected} onClose={() => setForm(null)} /> : null}
    </Screen>
  );
}

function EventDetails({ event, onClose, onEdit }: { event: CalendarEvent; onClose: () => void; onEdit: (series: boolean) => void }) {
  const colors = useThemeColors();
  const { t, language } = useI18n();
  const { busy, run } = useAction();
  const own = useAuthStore((s) => s.account?.emailAddress.toLowerCase());
  const calendar = useCalendarStore((s) => s.calendars).find((c) => c.url === event.resource.collectionUrl);
  const { remove, respond } = useCalendarStore.getState();
  const [scope, setScope] = useState<'one' | 'series'>('one');
  const series = !event.recurrenceId || scope === 'series';
  const invited = !!event.organizer && event.organizer !== own;
  const format = (ms: number) =>
    new Intl.DateTimeFormat(language, event.allDay ? { dateStyle: 'full' } : { dateStyle: 'medium', timeStyle: 'short' }).format(ms);
  const last = event.allDay ? addDays(new Date(event.endMs), -1).getTime() : event.endMs;
  const range =
    last <= event.startMs
      ? format(event.startMs)
      : `${format(event.startMs)} – ${
          !event.allDay && dayKey(new Date(last)) === dayKey(new Date(event.startMs))
            ? new Intl.DateTimeFormat(language, { timeStyle: 'short' }).format(last)
            : format(last)
        }`;
  const act = (action: () => Promise<void>) => void run(action).then((ok) => ok && onClose());

  const line = (icon: React.ComponentProps<typeof Icon>['name'], text: string) => (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <Icon name={icon} size={18} color={colors.text2} />
      <Txt selectable style={{ flex: 1 }}>
        {text}
      </Txt>
    </View>
  );

  return (
    <Dialog
      visible
      title={event.title || '—'}
      onClose={() => !busy && onClose()}
      footer={
        <>
          {calendar?.canDelete && !invited ? (
            <Button
              title={t('delete')}
              kind="danger"
              icon="trash-2"
              disabled={busy}
              onPress={() =>
                Alert.alert(t('deleteQuestion'), `${event.title}${event.recurrenceId ? ` · ${t(series ? 'wholeSeries' : 'onlyThis')}` : ''}`, [
                  { text: t('cancel'), style: 'cancel' },
                  { text: t('delete'), style: 'destructive', onPress: () => act(() => remove(event, series)) },
                ])
              }
            />
          ) : null}
          {calendar?.canEdit && !invited ? (
            <Button title={t('edit')} icon="edit-2" disabled={busy} onPress={() => onEdit(series)} style={{ flex: 1 }} />
          ) : null}
        </>
      }
    >
      {line('clock', range)}
      {event.location ? line('map-pin', event.location) : null}
      {event.organizer ? line('user', `${t('organizer')}: ${event.organizer}`) : null}
      {calendar ? line('calendar', calendar.canEdit ? calendar.name : `${calendar.name} · ${t('readOnly')}`) : null}
      {event.description ? line('align-left', event.description) : null}
      {event.recurrenceId ? (
        <Segment
          options={[
            { value: 'one', label: t('onlyThis') },
            { value: 'series', label: t('wholeSeries') },
          ]}
          value={scope}
          onChange={setScope}
        />
      ) : null}
      {invited && event.participation && calendar?.canEdit ? (
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(
            [
              ['ACCEPTED', 'accept'],
              ['TENTATIVE', 'tentative'],
              ['DECLINED', 'decline'],
            ] as [Participation, 'accept' | 'tentative' | 'decline'][]
          ).map(([value, label]) => (
            <Button
              key={value}
              title={t(label)}
              kind={event.participation === value ? 'primary' : 'secondary'}
              disabled={busy}
              onPress={() => act(() => respond(event, value, series))}
              style={{ flex: 1, paddingHorizontal: 6 }}
            />
          ))}
        </View>
      ) : null}
    </Dialog>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: 8, paddingTop: 10 },
  weekday: { width: '14.28%', textAlign: 'center', marginBottom: 4 },
  day: { width: '14.28%', height: 50, borderRadius: Radius.row, alignItems: 'center', justifyContent: 'center' },
  dayNumber: { width: 28, height: 28, borderRadius: 9, alignItems: 'center', justifyContent: 'center' },
  dots: { flexDirection: 'row', gap: 3, height: 6, marginTop: 3 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  calendars: { gap: 8, paddingHorizontal: 14, paddingTop: 10 },
  calendar: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 40, borderRadius: Radius.control, paddingHorizontal: 12 },
  swatch: { width: 12, height: 12, borderRadius: 4, borderWidth: 2 },
  agenda: { marginTop: 12, padding: 16, gap: 10, borderTopWidth: 1 },
  event: { borderLeftWidth: 4, borderRadius: Radius.control, paddingHorizontal: 12, paddingVertical: 10, gap: 2 },
});
