import { create } from 'zustand';
import { CalDavService } from '../services/caldav';
import type { CalendarEvent, DavCollection, EventDraft, Participation } from '../types';
import { monthGrid, addDays } from '../utils/dates';
import { currentSession } from './authStore';
import { scheduleReminders } from '../services/reminders';

interface CalendarState {
  calendars: DavCollection[];
  hidden: string[];
  events: CalendarEvent[];
  /** Any date within the displayed month. */
  month: number;
  skipped: number;
  isLoading: boolean;
  error: string | null;
  reset: () => void;
  setMonth: (month: Date) => Promise<void>;
  toggleCalendar: (url: string) => void;
  refresh: () => Promise<void>;
  save: (draft: EventDraft, target: { calendar: DavCollection } | { event: CalendarEvent; series: boolean }) => Promise<void>;
  remove: (event: CalendarEvent, series: boolean) => Promise<void>;
  respond: (event: CalendarEvent, participation: Participation, series: boolean) => Promise<void>;
}

export function calendarService(): CalDavService {
  const { account, password } = currentSession();
  return new CalDavService(account, password);
}

let generation = 0;

export const useCalendarStore = create<CalendarState>((set, get) => {
  const changed = async (operation: Promise<void>) => {
    await operation;
    await get().refresh();
    void scheduleReminders();
  };
  return {
    calendars: [],
    hidden: [],
    events: [],
    month: Date.now(),
    skipped: 0,
    isLoading: false,
    error: null,
    reset: () => {
      generation++;
      set({ calendars: [], hidden: [], events: [], month: Date.now(), skipped: 0, isLoading: false, error: null });
    },
    setMonth: async (month) => {
      set({ month: month.getTime() });
      await get().refresh();
    },
    toggleCalendar: (url) => {
      const { hidden } = get();
      set({ hidden: hidden.includes(url) ? hidden.filter((h) => h !== url) : [...hidden, url] });
    },
    refresh: async () => {
      const request = ++generation;
      set({ isLoading: true, error: null });
      try {
        const service = calendarService();
        const calendars = get().calendars.length ? get().calendars : await service.getCalendars();
        const days = monthGrid(new Date(get().month));
        const range = { startMs: days[0].getTime(), endMs: addDays(days[41], 1).getTime() };
        const results = await Promise.all(calendars.map((c) => service.getEvents(c, range)));
        if (request !== generation) return;
        set({
          calendars,
          events: results.flatMap((r) => r.events).sort((a, b) => a.startMs - b.startMs),
          skipped: results.reduce((sum, r) => sum + r.skipped, 0),
          isLoading: false,
        });
      } catch (error) {
        if (request === generation) set({ isLoading: false, error: error instanceof Error ? error.message : String(error) });
      }
    },
    save: (draft, target) =>
      changed(
        'calendar' in target
          ? calendarService().createEvent(target.calendar, draft)
          : calendarService().updateEvent(target.event, draft, target.series),
      ),
    remove: (event, series) => changed(calendarService().deleteEvent(event, series)),
    respond: (event, participation, series) => changed(calendarService().respond(event, participation, series)),
  };
});
