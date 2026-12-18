'use client';

import { useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { PRESETS, type Range, dayKey, fromKey, isDay, presetRange, rangeText } from '@/lib/dates';

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];

interface Props {
  chosen: { key: string | null; range: Range | null };
  perDay: Map<string, { count: number; total: string }>; // shown as dots on the little calendar
  onChoose: (choice: { range: string } | { from: string; to: string } | null) => void;
}

/** The Date button above the invoices: quick choices, a day on a little calendar, or from and to dates. */
export function DateFilter({ chosen, perDay, onChoose }: Props) {
  const [open, setOpen] = useState(false);
  const today = dayKey(new Date());
  const [shown, setShown] = useState(() => (chosen.range?.to ?? today).slice(0, 7)); // the month on the little calendar
  const box = useRef<HTMLDivElement>(null);

  // Closes when clicking elsewhere or pressing Esc
  useEffect(() => {
    if (!open) return;
    const away = (event: MouseEvent) => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
    const esc = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    return () => {
      document.removeEventListener('mousedown', away);
      document.removeEventListener('keydown', esc);
    };
  }, [open]);

  const toggle = () => {
    if (!open) setShown((chosen.range?.to ?? today).slice(0, 7));
    setOpen(!open);
  };
  const choose = (choice: Parameters<Props['onChoose']>[0]) => {
    onChoose(choice);
    setOpen(false);
  };

  const label = chosen.range
    ? chosen.key ? PRESETS.find((p) => p.key === chosen.key)?.name ?? rangeText(chosen.range) : rangeText(chosen.range)
    : 'All time';

  // The weeks of the month on the little calendar, Sunday first
  const [year, month] = shown.split('-').map(Number);
  const first = new Date(year, month - 1, 1, 12);
  const cells: (string | null)[] = Array.from({ length: first.getDay() }, () => null);
  for (let d = 1; d <= new Date(year, month, 0).getDate(); d += 1) cells.push(dayKey(new Date(year, month - 1, d, 12)));
  const move = (by: number) => {
    const next = new Date(year, month - 1 + by, 1, 12);
    setShown(dayKey(next).slice(0, 7));
  };
  const range = chosen.range;

  return (
    <div className="date-filter" ref={box}>
      <button type="button" className={range ? 'date-button set' : 'date-button'} onClick={toggle} aria-expanded={open} aria-haspopup="dialog">
        <Icon name="calendar" size={15} />
        <span>{label}</span>
        {range && chosen.key && <small>{rangeText(range)}</small>}
        <Icon name="down" size={14} />
      </button>
      {range && (
        <button type="button" className="tool date-clear" onClick={() => onChoose(null)} title="Show all time" aria-label="Show all time">
          <Icon name="close" size={14} />
        </button>
      )}

      {open && (
        <div className="date-pop" role="dialog" aria-label="Choose the dates">
          <ul className="presets">
            {PRESETS.map(({ key, name }) => {
              const days = presetRange(key)!;
              return (
                <li key={key}>
                  <button type="button" aria-pressed={chosen.key === key} onClick={() => choose({ range: key })}>
                    <span>{name}</span><small>{rangeText(days)}</small>
                  </button>
                </li>
              );
            })}
            <li>
              <button type="button" aria-pressed={!range} onClick={() => choose(null)}><span>All time</span><small>Every invoice</small></button>
            </li>
          </ul>

          <div className="pick">
            <div className="month">
              <button type="button" className="tool" onClick={() => move(-1)} aria-label="Previous month"><Icon name="left" size={15} /></button>
              <strong>{first.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</strong>
              <button type="button" className="tool" onClick={() => move(1)} aria-label="Next month"><Icon name="right" size={15} /></button>
            </div>
            <div className="days" role="grid">
              {WEEKDAYS.map((d, n) => <span key={n} className="weekday">{d}</span>)}
              {cells.map((key, n) => {
                if (!key) return <span key={`gap${n}`} />;
                const has = perDay.get(key);
                const inside = range && key >= range.from && key <= range.to;
                const classes = [
                  inside && 'in', range && key === range.from && 'start', range && key === range.to && 'end',
                  key === today && 'today', has && 'has',
                ].filter(Boolean).join(' ');
                return (
                  <button key={key} type="button" className={classes || undefined} onClick={() => choose({ from: key, to: key })}
                    title={has ? `${has.count} ${has.count === 1 ? 'invoice' : 'invoices'}, ${has.total}` : 'No invoices'}
                    aria-label={`${fromKey(key).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}${has ? `, ${has.count} invoices` : ''}`}>
                    {Number(key.slice(8))}
                  </button>
                );
              })}
            </div>
            <p className="hint">Click a day to see its invoices. A dot means there are invoices that day.</p>
            <div className="between">
              <label>From
                <input type="date" value={range?.from ?? ''} max={range?.to}
                  onChange={(e) => isDay(e.target.value) && onChoose({ from: e.target.value, to: range && range.to >= e.target.value ? range.to : e.target.value })} />
              </label>
              <label>To
                <input type="date" value={range?.to ?? ''} min={range?.from}
                  onChange={(e) => isDay(e.target.value) && onChoose({ from: range && range.from <= e.target.value ? range.from : e.target.value, to: e.target.value })} />
              </label>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
