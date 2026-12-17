'use client';

import { useEffect, useState } from 'react';
import { Dialog } from '@/components/Dialog';
import type { Question } from '@/lib/ask';

interface Asked {
  question: Question;
  answer: (yes: boolean) => void;
}

/** Shows the questions from ask(). It is in the layout, so every page can use it. */
export function Ask() {
  const [asked, setAsked] = useState<Asked | null>(null);

  useEffect(() => {
    const listen = (event: Event) => setAsked((event as CustomEvent<Asked>).detail);
    window.addEventListener('ask', listen);
    return () => window.removeEventListener('ask', listen);
  }, []);

  if (!asked) return null;
  const { question, answer } = asked;
  const close = (yes: boolean) => {
    setAsked(null);
    answer(yes);
  };
  return (
    <Dialog title={question.title} subtitle={question.text} small onClose={() => close(false)}>
      {(leave) => (
      <div className="buttons">
        <button type="button" autoFocus onClick={() => leave()}>Cancel</button>
        <button type="button" className={question.danger ? 'danger' : 'primary'} onClick={() => leave(() => close(true))}>{question.action}</button>
      </div>
      )}
    </Dialog>
  );
}
