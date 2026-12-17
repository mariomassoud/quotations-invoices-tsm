'use client';

import { type ReactNode, useEffect, useId, useRef } from 'react';
import { Icon } from '@/components/Icon';

const LEAVE = 140; // milliseconds, the same as dialog[data-leaving] in globals.css

/** Fades the window out, then closes it. */
type Leave = (then?: () => void) => void;

interface Props {
  title: string;
  subtitle?: string;
  small?: boolean;
  onClose: () => void;
  children: ReactNode | ((leave: Leave) => ReactNode);
}

/** A window on top of the page. Escape and the cross close it. */
export function Dialog({ title, subtitle, small = false, onClose, children }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const leaving = useRef(false);
  const id = useId();
  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  const leave: Leave = (then = onClose) => {
    if (leaving.current) return;
    leaving.current = true;
    dialog.current?.setAttribute('data-leaving', '');
    setTimeout(then, LEAVE);
  };

  return (
    <dialog ref={dialog} className={small ? 'small' : undefined} aria-labelledby={id} onClose={() => leave()}
      onCancel={(event) => { event.preventDefault(); leave(); }}>
      <header>
        <div><h2 id={id}>{title}</h2>{subtitle && <p>{subtitle}</p>}</div>
        <button type="button" className="tool" aria-label="Close" onClick={() => leave()}><Icon name="close" size={20} /></button>
      </header>
      {typeof children === 'function' ? children(leave) : children}
    </dialog>
  );
}
