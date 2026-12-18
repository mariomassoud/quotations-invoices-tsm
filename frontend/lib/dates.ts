// Date ranges for filtering invoices: Today, Last week, a chosen day... Dates are "2026-12-17" strings,
// so they compare in the right order as plain text.

export interface Range {
  from: string;
  to: string; // the same as from for one day
}

const pad = (n: number) => String(n).padStart(2, '0');
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const fromKey = (key: string) => new Date(`${key}T12:00:00`); // midday, so no time zone moves it a day
export const isDay = (value: string | null | undefined): value is string =>
  Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(fromKey(value).getTime()));

const shift = (d: Date, days: number) => {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
};
const span = (from: Date, to: Date): Range => ({ from: dayKey(from), to: dayKey(to) });

/** The quick choices. Weeks start on Sunday, as on US calendars. */
export const PRESETS = [
  { key: 'today', name: 'Today' },
  { key: 'yesterday', name: 'Yesterday' },
  { key: 'this-week', name: 'This week' },
  { key: 'last-week', name: 'Last week' },
  { key: 'last-7', name: 'Last 7 days' },
  { key: 'this-month', name: 'This month' },
  { key: 'last-month', name: 'Last month' },
  { key: 'last-30', name: 'Last 30 days' },
  { key: 'this-quarter', name: 'This quarter' },
  { key: 'this-year', name: 'This year' },
  { key: 'last-year', name: 'Last year' },
] as const;
export type Preset = (typeof PRESETS)[number]['key'];

/** The days a quick choice covers, counted from today. */
export function presetRange(key: string, now = new Date()): Range | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const y = today.getFullYear();
  const m = today.getMonth();
  const sunday = shift(today, -today.getDay());
  switch (key) {
    case 'today': return span(today, today);
    case 'yesterday': return span(shift(today, -1), shift(today, -1));
    case 'this-week': return span(sunday, shift(sunday, 6));
    case 'last-week': return span(shift(sunday, -7), shift(sunday, -1));
    case 'last-7': return span(shift(today, -6), today);
    case 'this-month': return span(new Date(y, m, 1, 12), new Date(y, m + 1, 0, 12));
    case 'last-month': return span(new Date(y, m - 1, 1, 12), new Date(y, m, 0, 12));
    case 'last-30': return span(shift(today, -29), today);
    case 'this-quarter': {
      const first = m - (m % 3);
      return span(new Date(y, first, 1, 12), new Date(y, first + 3, 0, 12));
    }
    case 'this-year': return span(new Date(y, 0, 1, 12), new Date(y, 11, 31, 12));
    case 'last-year': return span(new Date(y - 1, 0, 1, 12), new Date(y - 1, 11, 31, 12));
    default: return null;
  }
}

/** What the address asks for: ?range=last-week, or ?from=2026-12-01&to=2026-12-05, or just ?from=2026-12-17 for one day. */
export function readRange(range: string | null, from: string | null, to: string | null): { key: string | null; range: Range | null } {
  if (range) {
    const found = presetRange(range);
    if (found) return { key: range, range: found };
  }
  if (isDay(from)) {
    const end = isDay(to) ? to : from;
    return { key: null, range: end < from ? { from: end, to: from } : { from, to: end } };
  }
  return { key: null, range: null };
}

export const inRange = (date: string, range: Range) => date >= range.from && date <= range.to;
export const days = (range: Range) => Math.round((fromKey(range.to).getTime() - fromKey(range.from).getTime()) / 86_400_000) + 1;

/** The same number of days just before, to compare with. A whole month is compared with the month before. */
export function previous(range: Range): Range {
  const from = fromKey(range.from);
  const to = fromKey(range.to);
  const wholeMonth = from.getDate() === 1 && shift(to, 1).getDate() === 1 && from.getMonth() === to.getMonth();
  if (wholeMonth) return span(new Date(from.getFullYear(), from.getMonth() - 1, 1, 12), shift(from, -1));
  return span(shift(from, -days(range)), shift(from, -1));
}

/** "Wed, Dec 17", "Dec 6 – 12", "Nov 29 – Dec 5", "Dec 20, 2025 – Jan 2, 2026" */
export function rangeText(range: Range, long = false): string {
  const from = fromKey(range.from);
  const to = fromKey(range.to);
  const thisYear = new Date().getFullYear();
  if (range.from === range.to) {
    return from.toLocaleDateString('en-US', {
      weekday: long ? 'long' : 'short', month: long ? 'long' : 'short', day: 'numeric',
      ...(from.getFullYear() !== thisYear ? { year: 'numeric' } : {}),
    });
  }
  const sameYear = from.getFullYear() === to.getFullYear();
  const showYear = !sameYear || from.getFullYear() !== thisYear;
  const start = from.toLocaleDateString('en-US', { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) });
  const sameMonth = sameYear && from.getMonth() === to.getMonth();
  const end = to.toLocaleDateString('en-US', { ...(sameMonth ? {} : { month: 'short' }), day: 'numeric', ...(showYear ? { year: 'numeric' } : {}) });
  return `${start} – ${end}`;
}
