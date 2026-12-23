import React, { useState } from 'react';
import { Switch, View } from 'react-native';
import { useAction } from '../hooks/useAction';
import { useThemeColors } from '../hooks/useThemeColors';
import { useI18n } from '../i18n';
import { useCalendarStore } from '../store/calendarStore';
import type { CalendarEvent, EventDraft } from '../types';
import { seriesFields } from '../utils/calendar';
import { addDays, dayKey, fromDayKey } from '../utils/dates';
import { DateField } from './DateField';
import { FormFooter } from './FormFooter';
import { Choices, Dialog, Field, Txt } from './ui';

type Repeat = NonNullable<EventDraft['recurrence']> | '';

/** Edits `event`, or its whole series; without it, a new event starts on `day`. */
export function EventForm({ event, series = false, day, onClose }: {
  event?: CalendarEvent;
  series?: boolean;
  day: string;
  onClose: () => void;
}) {
  const colors = useThemeColors();
  const { t } = useI18n();
  const { busy, run } = useAction();
  const calendars = useCalendarStore((s) => s.calendars).filter((c) => c.canCreate);
  const { save } = useCalendarStore.getState();
  const [initial] = useState(() => {
    if (event) {
      const fields = series ? seriesFields(event.resource.data, event.uid) : event;
      const { title, description, location, allDay, startMs, endMs } = fields;
      const end = new Date(endMs);
      // iCalendar ends all-day events on the following day; people expect the last day.
      return { title, description, location, allDay, start: new Date(startMs), end: allDay ? addDays(end, -1) : end };
    }
    const start = fromDayKey(day);
    start.setHours(Math.min(new Date().getHours() + 1, 23));
    return { title: '', description: '', location: '', allDay: false, start, end: new Date(start.getTime() + 3_600_000) };
  });
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [location, setLocation] = useState(initial.location);
  const [allDay, setAllDay] = useState(initial.allDay);
  const [start, setStart] = useState(initial.start);
  const [end, setEnd] = useState(initial.end);
  const [calendarUrl, setCalendarUrl] = useState(calendars[0]?.url ?? '');
  const [repeat, setRepeat] = useState<Repeat>('');
  const [alarm, setAlarm] = useState(-1);
  const [error, setError] = useState('');

  const changeStart = (value: Date) => {
    // Keep the duration when the start moves.
    setEnd(new Date(value.getTime() + Math.max(0, end.getTime() - start.getTime())));
    setStart(value);
  };

  const submit = () => {
    if (!title.trim()) return setError(t('titleRequired'));
    if (allDay ? dayKey(end) < dayKey(start) : end < start) return setError(t('endBeforeStart'));
    setError('');
    const draft: EventDraft = {
      title: title.trim(),
      description,
      location,
      allDay,
      start: allDay ? dayKey(start) : start.toISOString(),
      end: allDay ? dayKey(addDays(end, 1)) : end.toISOString(),
    };
    const finish = (operation: () => Promise<void>) => void run(operation).then((ok) => ok && onClose());
    if (event) {
      finish(() => save(draft, { event, series }));
      return;
    }
    const calendar = calendars.find((c) => c.url === calendarUrl);
    if (!calendar) return setError(t('noCollection'));
    finish(() =>
      save(
        {
          ...draft,
          recurrence: repeat || undefined,
          alarmMinutes: alarm < 0 ? undefined : alarm,
          zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        },
        { calendar },
      ),
    );
  };

  return (
    <Dialog
      visible
      title={t(event ? 'editEvent' : 'newEvent')}
      onClose={() => !busy && onClose()}
      footer={<FormFooter busy={busy} onSave={submit} />}
    >
      <Field label={t('title')} value={title} onChangeText={setTitle} />
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44 }}>
        <Txt weight="medium" color={colors.text2} style={{ flex: 1 }}>
          {t('allDay')}
        </Txt>
        <Switch
          accessibilityLabel={t('allDay')}
          value={allDay}
          onValueChange={setAllDay}
          trackColor={{ false: colors.line, true: colors.accent }}
          thumbColor="#ffffff"
        />
      </View>
      <DateField label={t('starts')} value={start} onChange={changeStart} time={!allDay} />
      <DateField label={t('ends')} value={end} onChange={setEnd} time={!allDay} />
      <Field label={t('location')} value={location} onChangeText={setLocation} />
      <Field label={t('description')} value={description} onChangeText={setDescription} multiline />
      {event ? null : (
        <>
          {calendars.length > 1 ? (
            <Choices
              label={t('calendar')}
              options={calendars.map((c) => ({ value: c.url, label: c.name }))}
              value={calendarUrl}
              onChange={setCalendarUrl}
            />
          ) : null}
          <Choices<Repeat>
            label={t('repeat')}
            options={[
              { value: '', label: t('never') },
              { value: 'DAILY', label: t('daily') },
              { value: 'WEEKLY', label: t('weekly') },
              { value: 'MONTHLY', label: t('monthly') },
              { value: 'YEARLY', label: t('yearly') },
            ]}
            value={repeat}
            onChange={setRepeat}
          />
          <Choices
            label={t('reminder')}
            options={[
              { value: -1, label: t('none') },
              { value: 5, label: `5 ${t('minutes')}` },
              { value: 15, label: `15 ${t('minutes')}` },
              { value: 30, label: `30 ${t('minutes')}` },
              { value: 60, label: t('hour') },
              { value: 1440, label: t('day') },
            ]}
            value={alarm}
            onChange={setAlarm}
          />
        </>
      )}
      {error ? <Txt color={colors.danger}>{error}</Txt> : null}
    </Dialog>
  );
}
