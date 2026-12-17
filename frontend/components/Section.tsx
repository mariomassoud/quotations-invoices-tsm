import type { ReactNode } from 'react';

interface Props {
  title: string;
  hint?: string;
  id?: string;
  children: ReactNode;
}

/** One part of a form, on its own card. */
export function Section({ title, hint, id, children }: Props) {
  return (
    <section className="card" id={id}>
      <h2>{title}</h2>
      {hint && <p className="hint">{hint}</p>}
      {children}
    </section>
  );
}
