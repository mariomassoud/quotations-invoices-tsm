import type { ReactNode } from 'react';
import { Icon } from '@/components/Icon';

interface Props {
  title: string;
  count?: number;
  note?: ReactNode; // a label or short text after the title
  children?: ReactNode; // the buttons on the right
  onBack?: () => void; // shows a Back button before the title
  backLabel?: string;
}

export function PageHeader({ title, count, note, children, onBack, backLabel = 'Back' }: Props) {
  return (
    <div className="page-header">
      {onBack && (
        <button type="button" className="back" onClick={onBack} title={backLabel} aria-label={backLabel}>
          <Icon name="back" size={16} /><span>Back</span>
        </button>
      )}
      <h1>{title}</h1>
      {count !== undefined && <span className="count">{count}</span>}
      {note}
      {children && <div className="actions">{children}</div>}
    </div>
  );
}
