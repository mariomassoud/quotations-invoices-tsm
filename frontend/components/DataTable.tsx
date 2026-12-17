'use client';

import { type MouseEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { Skeleton } from '@/components/Skeleton';

export interface Column<Row> {
  key: string;
  label: string;
  sort?: (row: Row) => string | number; // leave out if the column can't be sorted
  num?: boolean;
  className?: string;
  render: (row: Row) => ReactNode;
}

interface Props<Row> {
  name: string; // what the rows are called, such as "clients"
  columns: Column<Row>[];
  rows: Row[];
  filter: string; // goes back to the first page when this changes
  empty: string;
  loading?: boolean;
  onOpen: (row: Row) => void;
  ticked?: Set<number>; // leave out if rows can't be ticked
  onTick?: (ids: number[], on: boolean) => void;
}

const SIZES = [10, 20, 50, 100];

// Page, order and scroll position of each list, so going back shows it as you left it
interface View { page: number; size: number; sort: { key: string; down: boolean } | null; scroll: number }
const views = new Map<string, View>();

export function DataTable<Row extends { id: number }>({ name, columns, rows, filter, empty, loading = false, onOpen, ticked, onTick }: Props<Row>) {
  const [view, setView] = useState<View>(() => views.get(name) ?? { page: 1, size: 50, sort: null, scroll: 0 });
  const frame = useRef<HTMLDivElement>(null);
  const change = (changes: Partial<View>) => {
    const next = { ...view, scroll: 0, ...changes };
    views.set(name, next);
    setView(next);
    frame.current?.scrollTo(0, 0);
  };

  useLayoutEffect(() => {
    const box = frame.current;
    if (!box) return;
    box.scrollTop = views.get(name)?.scroll ?? 0;
    const keep = () => { views.set(name, { ...(views.get(name) ?? view), scroll: box.scrollTop }); };
    box.addEventListener('scroll', keep, { passive: true });
    return () => box.removeEventListener('scroll', keep);
    // Only when the list opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  const lastFilter = useRef(filter);
  useEffect(() => {
    if (lastFilter.current === filter) return;
    lastFilter.current = filter;
    change({ page: 1 });
  });

  const column = columns.find((c) => c.key === view.sort?.key);
  const order = column?.sort;
  const sorted = order
    ? [...rows].sort((a, b) => {
      const [x, y] = [order(a), order(b)];
      const way = typeof x === 'number' && typeof y === 'number' ? x - y
        : String(x).localeCompare(String(y), 'en', { numeric: true, sensitivity: 'base' });
      return view.sort?.down ? -way : way;
    })
    : rows;
  const pages = Math.max(1, Math.ceil(rows.length / view.size));
  const page = Math.min(view.page, pages);
  const shown = sorted.slice((page - 1) * view.size, page * view.size);
  const allTicked = Boolean(ticked) && shown.length > 0 && shown.every((row) => ticked?.has(row.id));
  const someTicked = shown.some((row) => ticked?.has(row.id));

  /** First click sorts, second turns it round, third goes back to the usual order. */
  const sortBy = (key: string) => change({
    page: 1,
    sort: view.sort?.key !== key ? { key, down: false } : view.sort.down ? null : { key, down: true },
  });
  const open = (event: MouseEvent, row: Row) => {
    if ((event.target as Element).closest('a, button, label') || window.getSelection()?.toString()) return;
    onOpen(row);
  };

  return (
    <div className="data">
      <div className="frame" ref={frame}>
        <table>
          <thead>
            <tr>
              {ticked && (
                <th className="tick">
                  <label>
                    <input type="checkbox" aria-label="Select all on this page" checked={allTicked}
                      ref={(box) => { if (box) box.indeterminate = someTicked && !allTicked; }}
                      onChange={() => onTick?.(shown.map((row) => row.id), !allTicked)} />
                  </label>
                </th>
              )}
              {columns.map((c) => {
                const active = view.sort?.key === c.key;
                return (
                  <th key={c.key} className={c.num ? 'num' : undefined}
                    aria-sort={active ? (view.sort?.down ? 'descending' : 'ascending') : undefined}>
                    {c.sort
                      ? (
                        <button type="button" onClick={() => sortBy(c.key)}>
                          {c.label}<span className={active ? (view.sort?.down ? 'arrow on down' : 'arrow on') : 'arrow'}><Icon name="up" size={14} /></span>
                        </button>
                      )
                      : c.label}
                  </th>
                );
              })}
              <th className="end"><span className="unseen">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {shown.map((row) => (
              <tr key={row.id} className={ticked?.has(row.id) ? 'ticked' : undefined} onClick={(e) => open(e, row)}>
                {ticked && (
                  <td className="tick">
                    <label>
                      <input type="checkbox" aria-label="Select this row" checked={ticked.has(row.id)}
                        onChange={() => onTick?.([row.id], !ticked.has(row.id))} />
                    </label>
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c.key} className={[c.num && 'num', c.className].filter(Boolean).join(' ') || undefined}>{c.render(row)}</td>
                ))}
                <td className="end"><Icon name="forward" size={14} /></td>
              </tr>
            ))}
          </tbody>
        </table>
        {loading && <Skeleton />}
        {!loading && !rows.length && <p className="empty">{empty}</p>}
      </div>
      <div className="table-footer">
        <span>Showing <strong>{shown.length}</strong> of <strong>{rows.length}</strong> {name}</span>
        <div className="pager">
          <span>Per page</span>
          <div className="sizes">
            {SIZES.map((size) => (
              <button key={size} type="button" aria-pressed={view.size === size} onClick={() => change({ size, page: 1 })}>{size}</button>
            ))}
          </div>
          <span className="divider" />
          <button type="button" disabled={page <= 1} onClick={() => change({ page: page - 1 })}>Previous</button>
          <span>Page {page} of {pages}</span>
          <button type="button" disabled={page >= pages} onClick={() => change({ page: page + 1 })}>Next</button>
        </div>
      </div>
    </div>
  );
}
