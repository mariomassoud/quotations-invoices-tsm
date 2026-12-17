import type { ReactNode } from 'react';

interface Props {
  title: string;
  count?: number;
  note?: ReactNode; // a label or short text after the title
  children?: ReactNode; // the buttons on the right
}

export function PageHeader({ title, count, note, children }: Props) {
  return (
    <div className="page-header">
      <h1>{title}</h1>
      {count !== undefined && <span className="count">{count}</span>}
      {note}
      {children && <div className="actions">{children}</div>}
    </div>
  );
}
