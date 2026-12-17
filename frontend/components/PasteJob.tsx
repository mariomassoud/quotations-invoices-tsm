'use client';

import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { Section } from '@/components/Section';
import { ask } from '@/lib/ask';
import { type ParsedJob, parseJob } from '@/lib/parseJob';

interface Props {
  startOpen: boolean;
  hasJob: boolean; // the form already has a job in it
  onFill: (job: ParsedJob, replace: boolean) => void;
}

/** Paste a job written as text and fill in the form from it. */
export function PasteJob({ startOpen, hasJob, onFill }: Props) {
  const [open, setOpen] = useState(startOpen);
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ good: string; problems: string[] } | null>(null);

  const fill = async (replace: boolean) => {
    const job = parseJob(text);
    const lines = job.parts.reduce((sum, part) => sum + part.items.length, 0);
    if (!lines) {
      setResult({ good: '', problems: ['No breakdown lines were found. Write them like "Wax ring: $20" or "Tech 1: 2 x $120= $240".'] });
      return;
    }
    if (replace && hasJob && !await ask({
      title: 'Replace the job?', text: 'The findings, scope and breakdown in the form now are replaced by the pasted text.', action: 'Replace',
    })) return;
    onFill(job, replace);
    setText('');
    const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
    setResult({
      good: `Filled in ${count(job.parts.length, 'part')} and ${count(lines, 'breakdown line')}.`,
      problems: job.problems,
    });
  };

  return (
    <Section title="Paste a job">
      {!open && <button type="button" onClick={() => setOpen(true)}><Icon name="paste" />Paste text to fill in the form</button>}
      {open && (
        <>
          <p className="hint">Paste the whole text, or just the breakdown. Headings like NOTE, SCOPE OF WORK, BREAKDOWN and ADDITIONAL are recognized.</p>
          <textarea value={text} rows={6} aria-label="Job text" onChange={(e) => setText(e.target.value)}
            placeholder={'The team went on-site…\n\nSCOPE OF WORK:\n…\n\nBREAKDOWN:\nIncurred: $150\nTech 1 repair EMG: 2 x $120= $240'} />
          <div className="buttons">
            {hasJob
              ? (
                <>
                  <button type="button" disabled={!text.trim()} onClick={() => fill(false)}>Add to this job</button>
                  <button type="button" disabled={!text.trim()} onClick={() => fill(true)}>Replace the job</button>
                </>
              )
              : <button type="button" disabled={!text.trim()} onClick={() => fill(true)}>Fill in the form</button>}
          </div>
        </>
      )}
      {result && (
        <div className="paste-result" role="status">
          {result.good && <p>{result.good} {result.problems.length ? 'Please check:' : 'Review it below before making the PDF.'}</p>}
          {result.problems.length > 0 && <ul className="problem">{result.problems.map((line) => <li key={line}>{line}</li>)}</ul>}
        </div>
      )}
    </Section>
  );
}
