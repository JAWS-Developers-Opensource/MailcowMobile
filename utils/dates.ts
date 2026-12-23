/** Local calendar-day arithmetic. Days are YYYY-MM-DD strings. */

export function dayKey(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function fromDayKey(key: string): Date {
  const [year, month, day] = key.split('-').map(Number);
  return new Date(year, month - 1, day);
}

export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days, date.getHours(), date.getMinutes());
}

/** Six Monday-first weeks covering the month of `date`. */
export function monthGrid(date: Date): Date[] {
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

/** Days an event touches; the end is exclusive. */
export function eventDays(startMs: number, endMs: number): string[] {
  const last = new Date(Math.max(startMs, endMs - 1));
  const start = new Date(startMs);
  const days: string[] = [];
  for (let day = new Date(start.getFullYear(), start.getMonth(), start.getDate()); day <= last && days.length < 400; day = addDays(day, 1)) {
    days.push(dayKey(day));
  }
  return days;
}
