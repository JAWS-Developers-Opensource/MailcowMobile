/**
 * Calendar reminders as local notifications. They are planned while the app is
 * running for the coming two weeks; nothing runs in the background.
 */

import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';
import { currentSession } from '../store/authStore';
import { usePrefsStore } from '../store/prefsStore';
import type { CalendarEvent } from '../types';
import { CalDavService } from './caldav';

const HORIZON = 14 * 86_400_000;
// iOS keeps at most 64 pending notifications.
const MAX_PENDING = 60;
const CHANNEL = 'calendar';

export function plannedReminders(events: CalendarEvent[], leadMinutes: number, nowMs: number) {
  return events
    .filter((event) => event.participation !== 'DECLINED')
    .flatMap((event) => {
      const alarms = event.alarms.length ? event.alarms.map((a) => a.triggerMs) : [event.startMs - leadMinutes * 60_000];
      return [...new Set(alarms)].map((triggerMs) => ({ title: event.title, startMs: event.startMs, allDay: event.allDay, triggerMs }));
    })
    .filter((reminder) => reminder.triggerMs > nowMs)
    .sort((a, b) => a.triggerMs - b.triggerMs)
    .slice(0, MAX_PENDING);
}

export async function requestReminderPermission(): Promise<boolean> {
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(CHANNEL, {
      name: 'Calendar',
      importance: Notifications.AndroidImportance.HIGH,
    });
  }
  return (await Notifications.requestPermissionsAsync()).granted;
}

export function cancelReminders(): Promise<void> {
  return Notifications.cancelAllScheduledNotificationsAsync();
}

let run = 0;

/** Rebuild the plan from the server. Keeps the previous plan when the server is unreachable. */
export async function scheduleReminders(): Promise<void> {
  const { calendarReminders, leadMinutes } = usePrefsStore.getState();
  if (!calendarReminders) return;
  const request = ++run;
  try {
    const { account, password, isCurrent } = currentSession();
    const service = new CalDavService(account, password);
    const range = { startMs: Date.now(), endMs: Date.now() + HORIZON };
    const results = await Promise.all((await service.getCalendars()).map((c) => service.getEvents(c, range)));
    if (request !== run || !isCurrent() || !usePrefsStore.getState().calendarReminders) return;
    await cancelReminders();
    for (const reminder of plannedReminders(results.flatMap((r) => r.events), leadMinutes, Date.now())) {
      if (request !== run) return;
      const start = new Date(reminder.startMs);
      await Notifications.scheduleNotificationAsync({
        content: {
          title: reminder.title,
          body: reminder.allDay ? start.toLocaleDateString() : start.toLocaleString(),
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: reminder.triggerMs,
          channelId: CHANNEL,
        },
      });
    }
  } catch {
    // Offline or signed out: the reminders already planned stay in place.
  }
}
