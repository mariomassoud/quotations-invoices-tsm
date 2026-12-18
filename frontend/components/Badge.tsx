import type { ReactNode } from 'react';

interface Props {
  tone?: 'neutral' | 'info' | 'success' | 'warning' | 'error';
  title?: string;
  children: ReactNode;
}

export function Badge({ tone = 'neutral', title, children }: Props) {
  return <span className={`badge ${tone}`} title={title}>{children}</span>;
}

export function KindBadge({ kind }: { kind: 'quotation' | 'increase' }) {
  return kind === 'increase' ? <Badge tone="warning">INCREASE</Badge> : <Badge tone="info">Quotation</Badge>;
}
