'use client';

import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';

interface Note {
  text: string;
  bad: boolean;
}

const LEAVE = 200; // milliseconds, the same as #message.leaving in globals.css

export function Message() {
  const [note, setNote] = useState<Note | null>(null);
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const listen = (event: Event) => {
      setLeaving(false);
      setNote((event as CustomEvent<Note>).detail);
    };
    window.addEventListener('say', listen);
    return () => window.removeEventListener('say', listen);
  }, []);

  useEffect(() => {
    if (!note) return;
    const timer = setTimeout(() => setLeaving(true), note.bad ? 9000 : 4000);
    return () => clearTimeout(timer);
  }, [note]);
  useEffect(() => {
    if (!leaving) return;
    const timer = setTimeout(() => { setNote(null); setLeaving(false); }, LEAVE);
    return () => clearTimeout(timer);
  }, [leaving]);

  return (
    <div id="message" role="status" className={[note?.bad && 'bad', leaving && 'leaving'].filter(Boolean).join(' ')} hidden={!note}>
      <Icon name={note?.bad ? 'stop' : 'check'} size={20} />
      <span>{note?.text}</span>
      <button type="button" className="tool" aria-label="Dismiss" onClick={() => setLeaving(true)}><Icon name="close" /></button>
    </div>
  );
}
