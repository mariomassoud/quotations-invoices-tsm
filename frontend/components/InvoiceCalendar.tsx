'use client';

import Link from 'next/link';
import { type CSSProperties, type KeyboardEvent, useEffect, useMemo, useRef } from 'react';
import { Badge } from '@/components/Badge';
import { Icon } from '@/components/Icon';
import { addUp, money } from '@/lib/api';
import type { InvoiceSummary } from '@/lib/types';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHOWN = 3; // invoices shown in a day, the others behind "+2 more"

const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (key: string) => new Date(`${key}T12:00:00`); // midday, so no time zone moves it a day
export const monthOf = (key: string) => key.slice(0, 7);
const isMonth = (value: string | null): value is string => Boolean(value && /^\d{4}-(0[1-9]|1[0-2])$/.test(value));
const isDay = (value: string | null): value is string => Boolean(value && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(fromKey(value).getTime()));
const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;
const sum = (list: InvoiceSummary[]) => list.reduce((total, i) => total + (Number(i.total) || 0), 0);
const shortMoney = (n: number) => (n >= 10_000 ? `$${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k` : `$${Math.round(n).toLocaleString('en-US')}`);

/** The month before or after "2026-12". */
function step(month: string, by: number): string {
  const [year, number] = month.split('-').map(Number);
  const day = new Date(year, number - 1 + by, 1);
  return `${day.getFullYear()}-${pad(day.getMonth() + 1)}`;
}

const monthName = (month: string, short = false) => {
  const [year, number] = month.split('-').map(Number);
  const name = MONTHS[number - 1];
  return short ? name.slice(0, 3) : `${name} ${year}`;
};

/** Each client keeps the same color everywhere in the calendar. */
const tint = (clientId: number | null) => `c${(clientId ?? 0) % 8}`;

/** How each invoice stands: not finished, not emailed yet, or emailed. */
function standing(i: InvoiceSummary): { tone: 'error' | 'warning' | 'success'; text: string } {
  if (i.missing) return { tone: 'error', text: 'Incomplete' };
  if (!i.emailed_at) return { tone: 'warning', text: 'Not emailed' };
  return { tone: 'success', text: `Emailed ${new Date(i.emailed_at).toLocaleDateString('en-US')}` };
}

interface Props {
  invoices: InvoiceSummary[]; // already narrowed by the client, search and cards
  month: string | null; // "2026-12", from the address
  day: string | null; // "2026-12-17", the day opened on the side
  onPlace: (month: string, day: string | null) => void;
  onEmail: (invoice: InvoiceSummary) => void;
}

/** The invoices on a month calendar, by their invoice date. */
export function InvoiceCalendar({ invoices, month: asked, day: askedDay, onPlace, onEmail }: Props) {
  const today = dayKey(new Date());
  const month = isMonth(asked) ? asked : monthOf(today);
  const chosen = isDay(askedDay) && monthOf(askedDay) === month ? askedDay : null;
  const grid = useRef<HTMLDivElement>(null);

  const byDay = useMemo(() => {
    const days = new Map<string, InvoiceSummary[]>();
    for (const invoice of invoices) {
      if (!isDay(invoice.date)) continue;
      const list = days.get(invoice.date) ?? [];
      list.push(invoice);
      days.set(invoice.date, list);
    }
    for (const list of days.values()) list.sort((a, b) => Number(b.total) - Number(a.total));
    return days;
  }, [invoices]);

  // The six weeks on the page, Sunday first, with the days of the months around it
  const [year, number] = month.split('-').map(Number);
  const first = new Date(year, number - 1, 1, 12);
  const start = new Date(first);
  start.setDate(1 - first.getDay());
  const weeks: string[][] = [];
  for (let w = 0; w < 6; w += 1) {
    const week: string[] = [];
    for (let d = 0; d < 7; d += 1) {
      const day = new Date(start);
      day.setDate(start.getDate() + w * 7 + d);
      week.push(dayKey(day));
    }
    if (w < 4 || week.some((key) => monthOf(key) === month)) weeks.push(week);
  }

  const inMonth = invoices.filter((i) => isDay(i.date) && monthOf(i.date) === month);
  const before = invoices.filter((i) => isDay(i.date) && monthOf(i.date) === step(month, -1));
  const busiest = Math.max(0, ...[...byDay].filter(([key]) => monthOf(key) === month).map(([, list]) => sum(list)));
  const total = sum(inMonth);
  const change = sum(before) > 0 ? Math.round(((total - sum(before)) / sum(before)) * 100) : null;
  const unsent = inMonth.filter((i) => !i.missing && !i.emailed_at);
  const incomplete = inMonth.filter((i) => i.missing);
  const best = [...byDay].filter(([key]) => monthOf(key) === month).sort((a, b) => sum(b[1]) - sum(a[1]))[0];
  const undated = invoices.filter((i) => !isDay(i.date)).length;

  // The twelve months of the year, as small bars to jump between them
  const year12 = Array.from({ length: 12 }, (_, n) => {
    const key = `${year}-${pad(n + 1)}`;
    const list = invoices.filter((i) => isDay(i.date) && monthOf(i.date) === key);
    return { key, list, value: sum(list) };
  });
  const tallest = Math.max(1, ...year12.map((m) => m.value));

  const go = (to: string, day: string | null = null) => onPlace(to, day);
  const open = (key: string) => (key === chosen ? go(month) : go(monthOf(key), key));

  // Arrow keys move between days, Page Up and Page Down between months, T goes to today, Esc closes the day
  const keys = (event: KeyboardEvent) => {
    if ((event.target as HTMLElement).closest('input, select, textarea, a, button:not(.cell)')) return;
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key in moves) {
      event.preventDefault();
      const from = fromKey(chosen ?? (monthOf(today) === month ? today : `${month}-01`));
      from.setDate(from.getDate() + moves[event.key]);
      go(monthOf(dayKey(from)), dayKey(from));
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      go(step(month, event.key === 'PageUp' ? -1 : 1));
    } else if (event.key === 't' || event.key === 'T') {
      go(monthOf(today), today);
    } else if (event.key === 'Escape' && chosen) {
      go(month);
    }
  };

  // Keeps the chosen day in view and ready for the arrow keys
  useEffect(() => {
    if (chosen) grid.current?.querySelector<HTMLElement>(`[data-day="${chosen}"]`)?.focus({ preventScroll: false });
  }, [chosen]);

  const dayList = chosen ? byDay.get(chosen) ?? [] : [];
  const dated = [...byDay].filter(([key]) => monthOf(key) === month).sort(([a], [b]) => a.localeCompare(b));

  return (
    <div className="calendar" onKeyDown={keys}>
      <div className="cal-top">
        <div className="cal-nav">
          <button type="button" className="tool" onClick={() => go(step(month, -1))} aria-label="Previous month" title="Previous month (Page Up)">
            <Icon name="left" size={16} />
          </button>
          <h2>{monthName(month)}</h2>
          <button type="button" className="tool" onClick={() => go(step(month, 1))} aria-label="Next month" title="Next month (Page Down)">
            <Icon name="right" size={16} />
          </button>
          <button type="button" className="today" onClick={() => go(monthOf(today), today)} disabled={chosen === today} title="Today (T)">Today</button>
        </div>
        <dl className="cal-facts">
          <div>
            <dt>Invoiced</dt>
            <dd>{addUp(inMonth) || '$0.00'}</dd>
            <small>
              {plural(inMonth.length, 'invoice')}
              {change !== null && (
                <span className={change >= 0 ? 'up' : 'down'}> {change >= 0 ? '▲' : '▼'} {Math.abs(change)}% vs {monthName(step(month, -1), true)}</span>
              )}
            </small>
          </div>
          <div>
            <dt>Best day</dt>
            <dd>{best ? fromKey(best[0]).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) : '--'}</dd>
            <small>{best ? `${addUp(best[1])}, ${plural(best[1].length, 'invoice')}` : 'No invoices yet'}</small>
          </div>
          <div className={unsent.length ? 'warn' : undefined}>
            <dt>Not emailed</dt>
            <dd>{unsent.length}</dd>
            <small>{unsent.length ? addUp(unsent) : 'All sent'}</small>
          </div>
          {incomplete.length > 0 && (
            <div className="bad">
              <dt>Incomplete</dt>
              <dd>{incomplete.length}</dd>
              <small>{addUp(incomplete)}</small>
            </div>
          )}
        </dl>
      </div>

      <div className="cal-year" role="group" aria-label={`Months of ${year}`}>
        {year12.map(({ key, list, value }) => (
          <button key={key} type="button" aria-pressed={key === month} onClick={() => go(key)}
            title={`${monthName(key)}: ${list.length ? `${addUp(list)}, ${plural(list.length, 'invoice')}` : 'no invoices'}`}>
            <span className="bar"><i style={{ height: `${value ? Math.max(8, (value / tallest) * 100) : 0}%` }} /></span>
            <span>{monthName(key, true)}</span>
          </button>
        ))}
      </div>

      <div className={chosen ? 'cal-body open' : 'cal-body'}>
        <div className="cal-grid" ref={grid} role="grid" aria-label={`Invoices in ${monthName(month)}`}>
          <div className="cal-row head" role="row">
            {WEEKDAYS.map((name) => <div key={name} role="columnheader">{name}</div>)}
            <div role="columnheader" className="week">Week</div>
          </div>
          {weeks.map((week) => {
            const weekList = week.flatMap((key) => (monthOf(key) === month ? byDay.get(key) ?? [] : []));
            return (
              <div key={week[0]} className="cal-row" role="row">
                {week.map((key) => {
                  const list = byDay.get(key) ?? [];
                  const value = sum(list);
                  const other = monthOf(key) !== month;
                  const heat = !other && value && busiest ? Math.round(6 + (value / busiest) * 22) : 0;
                  const date = fromKey(key);
                  return (
                    <div key={key} role="gridcell" aria-selected={key === chosen}
                      className={['cell', other && 'other', key === today && 'today', key === chosen && 'chosen', [0, 6].includes(date.getDay()) && 'weekend'].filter(Boolean).join(' ')}
                      style={heat ? { '--heat': `${heat}%` } as CSSProperties : undefined}>
                      <button type="button" className="cell" data-day={key} onClick={() => open(key)}
                        aria-label={`${date.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}: ${list.length ? `${plural(list.length, 'invoice')}, ${addUp(list)}` : 'no invoices'}`}>
                        <span className="num">{date.getDate()}</span>
                        {list.length > 0 && <span className="sum">{shortMoney(value)}</span>}
                      </button>
                      <Link href={`/invoices/new?date=${key}`} className="add" title="New invoice on this day" aria-label={`New invoice on ${key}`}>
                        <Icon name="plus" size={13} />
                      </Link>
                      <ul>
                        {list.slice(0, SHOWN).map((i) => {
                          const how = standing(i);
                          return (
                            <li key={i.id}>
                              <Link href={`/invoices/${i.id}`} className={`chip ${tint(i.client_id)}`}
                                title={`${i.number || 'No number yet'}, ${i.client || 'no client'}, ${money(i.total, i.currency)}. ${how.text}`}>
                                <i className={`dot ${how.tone}`} />
                                <span>{i.number || 'No number'}</span>
                                <b>{shortMoney(Number(i.total) || 0)}</b>
                              </Link>
                            </li>
                          );
                        })}
                        {list.length > SHOWN && (
                          <li><button type="button" className="more" onClick={() => go(month, key)}>+{list.length - SHOWN} more</button></li>
                        )}
                      </ul>
                    </div>
                  );
                })}
                <div className="week" role="gridcell" aria-label={`Week total ${addUp(weekList) || '$0.00'}`}>
                  {weekList.length > 0 && <><b>{shortMoney(sum(weekList))}</b><small>{weekList.length}</small></>}
                </div>
              </div>
            );
          })}
        </div>

        {chosen && (
          <aside className="cal-day" aria-label="Invoices of the chosen day">
            <header>
              <div>
                <h3>{fromKey(chosen).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
                <p>{dayList.length ? `${plural(dayList.length, 'invoice')}, ${addUp(dayList)}` : 'No invoices on this day'}</p>
              </div>
              <button type="button" className="tool" onClick={() => go(month)} aria-label="Close the day" title="Close (Esc)"><Icon name="close" size={16} /></button>
            </header>
            <ul>
              {dayList.map((i) => {
                const how = standing(i);
                return (
                  <li key={i.id} className={tint(i.client_id)}>
                    <div className="line">
                      <Link href={`/invoices/${i.id}`} className="number">{i.number || 'No number yet'}</Link>
                      <b>{money(i.total, i.currency)}</b>
                    </div>
                    <span className="who">{i.client || 'No client yet'}</span>
                    <small>{[i.work_order && `WO ${i.work_order}`, i.store_name].filter(Boolean).join(' · ') || 'No store yet'}</small>
                    <div className="line">
                      <Badge tone={how.tone}>{how.text}</Badge>
                      <span className="acts">
                        {!i.missing && (
                          <>
                            <a className="tool" href={`/api/invoices/${i.id}/pdf`} target="_blank" rel="noreferrer" title="Open the PDF" aria-label={`PDF of ${i.number}`}><Icon name="file" size={15} /></a>
                            <button type="button" className="tool" onClick={() => onEmail(i)} title="Email" aria-label={`Email ${i.number}`}><Icon name="mail" size={15} /></button>
                          </>
                        )}
                        <Link href={`/invoices/${i.id}`} className="tool" title="Edit" aria-label={`Edit ${i.number || 'invoice'}`}><Icon name="pencil" size={15} /></Link>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Link href={`/invoices/new?date=${chosen}`} className="button"><Icon name="plus" size={15} />New invoice on this day</Link>
          </aside>
        )}
      </div>

      {/* On a phone: the days of the month that have invoices, as a list */}
      <ol className="cal-agenda">
        {dated.length === 0 && <li className="hint">No invoices in {monthName(month)}.</li>}
        {dated.map(([key, list]) => (
          <li key={key}>
            <h3>{fromKey(key).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })}<span>{addUp(list)}</span></h3>
            {list.map((i) => {
              const how = standing(i);
              return (
                <Link key={i.id} href={`/invoices/${i.id}`} className={`chip ${tint(i.client_id)}`}>
                  <i className={`dot ${how.tone}`} /><span>{i.number || 'No number'} · {i.client}</span><b>{money(i.total, i.currency)}</b>
                </Link>
              );
            })}
          </li>
        ))}
      </ol>

      <p className="cal-help">
        <span><i className="dot success" />Emailed</span>
        <span><i className="dot warning" />Not emailed</span>
        <span><i className="dot error" />Incomplete</span>
        <span className="keys">Arrow keys move between days, Page Up and Page Down between months, T goes to today.</span>
        {undated > 0 && <span>{plural(undated, 'invoice')} without a date {undated === 1 ? "isn't" : "aren't"} on the calendar.</span>}
      </p>
    </div>
  );
}
