'use client';

import { type DragEvent, type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react';
import { Dialog } from '@/components/Dialog';
import { type EmailPicture, EmailLookFields, pictureOf } from '@/components/EmailLookFields';
import { Icon } from '@/components/Icon';
import { api, say, sayError } from '@/lib/api';
import { ask } from '@/lib/ask';
import type { EmailDraft, EmailLook, EmailSent } from '@/lib/types';

const ADDRESS = /^[^\s@<>()[\]\\,;:"]+@[^\s@<>()[\]\\,;:"]+\.[^\s@<>()[\]\\,;:"]{2,}$/;
const BLOCKED = /\.(ade|adp|apk|appx|bat|cab|chm|cmd|com|cpl|dll|dmg|exe|hta|ins|isp|iso|jar|js|jse|lib|lnk|mde|msc|msi|msix|msp|mst|nsh|pif|ps1|scr|sct|shb|sys|vb|vbe|vbs|vxd|wsc|wsf|wsh)$/i;
const MB = 1024 * 1024;
const ROOM = 17 * MB; // for extra files: Gmail takes 25 MB per email, which holds about 18 MB of files with the invoice
const split = (text: string) => text.split(/[\s,;]+/).map((part) => part.trim()).filter(Boolean);
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
const size = (bytes: number) => (bytes < MB ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / MB).toFixed(1)} MB`);

/** "Dec 17, 2026, 6:40 PM" in this computer's time */
const when = (at: string) => new Date(at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });

interface Attached {
  key: number;
  file: File;
  smaller: boolean; // a picture made smaller to fit in the email
}

/**
 * A large photo becomes a JPEG of at most 2400 pixels, plenty to see the work done.
 * Anything else, or a picture the browser can't read (such as HEIC from an iPhone), stays as it is.
 */
async function shrink(file: File): Promise<{ file: File; smaller: boolean }> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * MB) return { file, smaller: false };
  try {
    const picture = await createImageBitmap(file);
    const scale = Math.min(1, 2400 / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(picture.width * scale);
    canvas.height = Math.round(picture.height * scale);
    const draw = canvas.getContext('2d')!;
    draw.fillStyle = '#fff'; // a see-through PNG gets a white background, as JPEG has none
    draw.fillRect(0, 0, canvas.width, canvas.height);
    draw.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const blob = await new Promise<Blob | null>((done) => { canvas.toBlob(done, 'image/jpeg', 0.85); });
    if (!blob || blob.size >= file.size) return { file, smaller: false };
    const name = file.name.replace(/\.(jpe?g|png|webp)$/i, '') + '.jpg';
    return { file: new File([blob], name, { type: 'image/jpeg' }), smaller: true };
  } catch {
    return { file, smaller: false };
  }
}

interface Props {
  invoiceId: number;
  title: string; // the invoice number
  onClose: () => void;
  onSent?: (sent: EmailSent[]) => void;
}

/** Emails an invoice: choose the addresses, add files, change the subject, message or signature, and send. */
export function EmailDialog({ invoiceId, title, onClose, onSent }: Props) {
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [loadProblem, setLoadProblem] = useState('');
  const [addresses, setAddresses] = useState<{ email: string; note: string }[]>([]);
  const [to, setTo] = useState<string[]>([]);
  const [typed, setTyped] = useState('');
  const [cc, setCc] = useState('');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [excel, setExcel] = useState(false);
  const [files, setFiles] = useState<Attached[]>([]);
  const [reading, setReading] = useState(0); // pictures being made smaller
  const [dragging, setDragging] = useState(false);
  const [look, setLook] = useState<EmailLook | null>(null);
  const [editingLook, setEditingLook] = useState(false);
  const [keepLook, setKeepLook] = useState(false); // the standard ones are set on Company details
  const [problem, setProblem] = useState('');
  const [busy, setBusy] = useState(false);
  const [picture, setPicture] = useState<EmailPicture>({ kind: null, url: '' });
  const picker = useRef<HTMLInputElement>(null);
  const nextKey = useRef(0);

  useEffect(() => {
    let current = true;
    api<EmailDraft>(`/invoices/${invoiceId}/email`).then((loaded) => {
      if (!current) return;
      setDraft(loaded);
      // Addresses used last time are on the list too, even if they were only typed in
      const known = [...loaded.addresses];
      for (const email of loaded.to) if (!known.some((a) => same(a.email, email))) known.push({ email, note: 'Used before' });
      setAddresses(known);
      setTo(loaded.to);
      setCc(loaded.cc.join(', '));
      setSubject(loaded.subject);
      setMessage(loaded.message);
      setLook(loaded.look);
      setPicture(pictureOf(loaded.logo));
    }).catch((error) => { if (current) setLoadProblem((error as Error).message); });
    return () => { current = false; };
  }, [invoiceId]);

  /** Takes an address off the list, and off the saved addresses of this client. */
  const forget = async (email: string, note: string) => {
    if (note === 'From the client details' && !await ask({
      title: `Remove ${email}?`,
      text: "It's also taken out of this client's details, so it isn't offered again.",
      action: 'Remove', danger: true,
    })) return;
    try {
      if (note !== 'Typed now') await api(`/invoices/${invoiceId}/email/forget`, 'POST', { email });
      setAddresses((old) => old.filter((a) => !same(a.email, email)));
      setTo((old) => old.filter((a) => !same(a, email)));
      say(`${email} removed from the list.`);
    } catch (error) { sayError(error); }
  };

  const tick = (email: string, on: boolean) =>
    setTo(on ? [...to.filter((a) => !same(a, email)), email] : to.filter((a) => !same(a, email)));

  /** Puts the typed addresses on the list, ticked. Returns them, or null if one isn't an address. */
  const addTyped = (): string[] | null => {
    const found = split(typed);
    const wrong = found.find((address) => !ADDRESS.test(address));
    if (wrong) {
      setProblem(`"${wrong}" is not an email address.`);
      return null;
    }
    if (!found.length) return [];
    const fresh = found.filter((email) => !addresses.some((a) => same(a.email, email)));
    setAddresses([...addresses, ...fresh.map((email) => ({ email, note: 'Typed now' }))]);
    setTo([...to.filter((a) => !found.some((b) => same(a, b))), ...found]);
    setTyped('');
    setProblem('');
    return found;
  };
  const addOnEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    addTyped();
  };

  const addFiles = async (chosen: File[]) => {
    const blocked = chosen.find((file) => BLOCKED.test(file.name));
    if (blocked) setProblem(`Gmail doesn't allow files like ${blocked.name}. Put it in a .zip or leave it out.`);
    const usable = chosen.filter((file) => !BLOCKED.test(file.name) && file.size > 0);
    if (!usable.length) return;
    if (!blocked) setProblem('');
    setReading((n) => n + usable.length);
    const ready = await Promise.all(usable.map(async (file) => {
      const result = await shrink(file);
      nextKey.current += 1;
      return { key: nextKey.current, ...result };
    }));
    setReading((n) => n - usable.length);
    setFiles((old) => [...old, ...ready].slice(0, 20));
    if (files.length + ready.length > 20) setProblem('The most is 20 files in one email.');
  };
  const drop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    void addFiles([...event.dataTransfer.files]);
  };
  const total = files.reduce((sum, { file }) => sum + file.size, 0);
  const tooBig = total > ROOM;

  const changeLook = (changes: Partial<EmailLook>) => setLook((old) => (old ? { ...old, ...changes } : old));

  const send = async (event: FormEvent, done: () => void) => {
    event.preventDefault();
    const extra = addTyped(); // an address typed but not added yet still counts
    if (extra === null) return;
    const recipients = [...to.filter((a) => !extra.some((b) => same(a, b))), ...extra];
    if (!recipients.length) {
      setProblem('Choose or type at least one address to send to.');
      return;
    }
    if (look && !look.name.trim()) {
      setEditingLook(true);
      setProblem('Type the name people see.');
      return;
    }
    setBusy(true);
    setProblem('');
    const form = new FormData();
    form.append('data', JSON.stringify({ to: recipients, cc, subject, message, excel, look, keep: keepLook }));
    for (const { file } of files) form.append('files', file, file.name);
    try {
      const result = await api<{ to: string[]; sent: EmailSent[] }>(`/invoices/${invoiceId}/email`, 'POST', form);
      say(`${title} emailed to ${result.to.join(', ')}.`);
      onSent?.(result.sent);
      done();
    } catch (error) {
      setProblem((error as Error).message);
      setBusy(false);
    }
  };

  const blocked = draft && (!draft.ready ? draft.setup : draft.problem);
  const last = draft?.sent[0];
  const signature = look && [look.title, look.phone, look.website, look.email].filter(Boolean);

  return (
    <Dialog title={`Email ${title}`} subtitle={draft?.from && look ? `From ${look.name} <${draft.from}>` : undefined} onClose={onClose}>
      {(leave) => (!draft || !look
        ? (
          <>
            <p className={loadProblem ? 'problem' : 'hint'} role={loadProblem ? 'alert' : undefined}>{loadProblem || 'Loading…'}</p>
            <div className="buttons"><button type="button" onClick={() => leave()}>Close</button></div>
          </>
        )
        : blocked
          ? (
            <>
              <p className="problem" role="alert">{draft.ready ? `This invoice can't be emailed yet. ${blocked}` : blocked}</p>
              <div className="buttons"><button type="button" onClick={() => leave()}>Close</button></div>
            </>
          )
          : (
            <form className={dragging ? 'email dragging' : 'email'} onSubmit={(event) => send(event, () => leave())} noValidate
              onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
              onDragLeave={(event) => { if (event.currentTarget === event.target) setDragging(false); }} onDrop={drop}>
              {last && (
                <p className="note" role="status">
                  <Icon name="mail" size={14} />
                  <span>
                    Already emailed {when(last.at)}{last.by && ` by ${last.by}`} to {[...last.to, ...last.cc].join(', ')}
                    {last.files.length > 0 && `, with ${last.files.length} more ${last.files.length === 1 ? 'file' : 'files'}`}.
                    {draft.sent.length > 1 && ` Sent ${draft.sent.length} times in all.`}
                  </span>
                </p>
              )}
              <fieldset>
                <legend>Send to</legend>
                {addresses.length > 0
                  ? (
                    <div className="addresses">
                      {addresses.map(({ email, note }) => (
                        <div key={email.toLowerCase()} className="address">
                          <label className="check">
                            <input type="checkbox" checked={to.some((a) => same(a, email))} onChange={(e) => tick(email, e.target.checked)} />
                            <span>{email}</span><small>{note}</small>
                          </label>
                          <button type="button" className="tool" title="Remove from the list" aria-label={`Remove ${email} from the list`}
                            onClick={() => forget(email, note)}><Icon name="close" size={14} /></button>
                        </div>
                      ))}
                    </div>
                  )
                  : <p className="hint">No address saved for this client yet. Type one below; it will be offered next time.</p>}
                <div className="add">
                  <input type="email" value={typed} placeholder="Add another address" aria-label="Add another address"
                    onChange={(e) => setTyped(e.target.value)} onKeyDown={addOnEnter} />
                  <button type="button" onClick={() => addTyped()} disabled={!typed.trim()}><Icon name="plus" size={14} />Add</button>
                </div>
              </fieldset>
              <label>CC, optional
                <input type="text" value={cc} onChange={(e) => setCc(e.target.value)} placeholder="Separate several with commas" />
              </label>
              <label>Subject
                <input type="text" value={subject} maxLength={300} onChange={(e) => setSubject(e.target.value)} />
              </label>
              <label>Message
                <textarea rows={6} value={message} onChange={(e) => setMessage(e.target.value)} />
              </label>

              <fieldset className="signature">
                <legend>Name and signature</legend>
                {!editingLook
                  ? (
                    <div className="look">
                      <div>
                        <span className="hint">People see: </span><b>{look.name}</b>
                        <div className="lines">
                          {look.logo !== 'none' && (look.logo === 'picture' && picture.url
                            ? <img className="logo-thumb" src={picture.url} alt="Logo" />
                            : <span className="logo-tag">TSM</span>)}
                          {signature && signature.length > 0
                            ? signature.map((text, n) => (n === 0 && look.title ? <b key={text}>{text}</b> : <span key={text}>{text}</span>))
                            : <span className="hint">No signature</span>}
                        </div>
                      </div>
                      <button type="button" onClick={() => setEditingLook(true)}><Icon name="pencil" size={14} />Edit</button>
                    </div>
                  )
                  : (
                    <div className="look-fields">
                      <EmailLookFields look={look} onChange={changeLook} picture={picture} onPicture={setPicture} />
                      <label className="check">
                        <input type="checkbox" checked={keepLook} onChange={(e) => setKeepLook(e.target.checked)} />Also make these the standard (Company details)
                      </label>
                    </div>
                  )}
              </fieldset>

              <fieldset>
                <legend>Attachments</legend>
                <ul className="attached">
                  <li><Icon name="file" size={14} /><span>{draft.file}</span><small>The invoice</small></li>
                  {files.map(({ key, file, smaller }) => (
                    <li key={key}>
                      <Icon name={file.type.startsWith('image/') ? 'image' : 'file'} size={14} />
                      <span>{file.name}</span>
                      <small>{size(file.size)}{smaller && ', made smaller'}</small>
                      <button type="button" className="tool" aria-label={`Remove ${file.name}`} title="Remove"
                        onClick={() => setFiles(files.filter((f) => f.key !== key))}><Icon name="close" size={14} /></button>
                    </li>
                  ))}
                </ul>
                <div className="attach">
                  <input ref={picker} type="file" multiple hidden onChange={(e) => {
                    void addFiles([...(e.target.files ?? [])]);
                    e.target.value = ''; // so the same file can be chosen again
                  }} />
                  <button type="button" onClick={() => picker.current?.click()} disabled={files.length >= 20}>
                    <Icon name="paperclip" size={14} />Attach files
                  </button>
                  <span className={tooBig ? 'problem' : 'hint'}>
                    {reading > 0 ? 'Getting the files ready…'
                      : files.length ? `${size(total)} of about ${size(ROOM)}${tooBig ? '. Too much for one email: leave some out.' : ''}`
                        : 'Such as completion pictures. You can also drop files here.'}
                  </span>
                  <label className="check">
                    <input type="checkbox" checked={excel} onChange={(e) => setExcel(e.target.checked)} />Also attach the Excel file
                  </label>
                </div>
              </fieldset>
              {problem && <p className="problem" role="alert">{problem}</p>}
              <div className="buttons">
                <button type="button" onClick={() => leave()}>Cancel</button>
                <button type="submit" className="primary" disabled={busy || reading > 0 || tooBig || !subject.trim() || !message.trim()}>
                  <Icon name="send" size={14} />{busy ? 'Sending…' : last ? 'Send again' : 'Send'}
                </button>
              </div>
            </form>
          ))}
    </Dialog>
  );
}
