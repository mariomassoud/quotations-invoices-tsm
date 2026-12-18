'use client';

import { Icon } from '@/components/Icon';
import { api, say, sayError } from '@/lib/api';
import { toPng } from '@/lib/picture';
import type { EmailLook } from '@/lib/types';

/** The logo picture of emails: one uploaded for emails, the company logo, or none yet. */
export interface EmailPicture {
  kind: 'own' | 'company' | null;
  url: string;
}

export const pictureOf = (kind: EmailPicture['kind']): EmailPicture =>
  ({ kind, url: kind ? `/api/email/logo?v=${Date.now()}` : '' });

interface Props {
  look: EmailLook;
  onChange: (changes: Partial<EmailLook>) => void;
  picture: EmailPicture;
  onPicture: (picture: EmailPicture) => void;
}

/** The name people see and the signature of invoice emails. In the email window and on Company details. */
export function EmailLookFields({ look, onChange: changeLook, picture, onPicture }: Props) {
  /** A logo only for emails: kept small, 480 pixels at most, so the email stays light. It saves straight away. */
  const chooseLogo = async (file: File | undefined) => {
    if (!file) return;
    try {
      await api('/email/logo', 'PUT', { png: await toPng(file, 480) });
      onPicture(pictureOf('own'));
      changeLook({ logo: 'picture' });
      say('Email logo saved.');
    } catch (error) { sayError(error); }
  };
  const removeLogo = async () => {
    try {
      await api('/email/logo', 'DELETE');
      const company = await fetch('/api/company/logo', { method: 'HEAD' }).then((r) => r.ok).catch(() => false);
      onPicture(pictureOf(company ? 'company' : null));
      say(company ? 'Email logo removed. Emails use the company logo again.' : 'Email logo removed.');
    } catch (error) { sayError(error); }
  };

  return (
    <>
      <label className="wide">Name people see
        <input type="text" value={look.name} maxLength={80} onChange={(e) => changeLook({ name: e.target.value })} />
        <small>Some people see the name saved in their own contacts instead.</small>
      </label>
      <label>Signature title
        <input type="text" value={look.title} maxLength={120} placeholder="Accounting Team" onChange={(e) => changeLook({ title: e.target.value })} />
      </label>
      <label>Phone
        <input type="tel" value={look.phone} maxLength={40} onChange={(e) => changeLook({ phone: e.target.value })} />
      </label>
      <label>Website
        <input type="text" value={look.website} maxLength={200} onChange={(e) => changeLook({ website: e.target.value })} />
      </label>
      <label>Email in the signature, optional
        <input type="email" value={look.email} maxLength={254} onChange={(e) => changeLook({ email: e.target.value })} />
      </label>
      <fieldset className="wide logo-choice">
        <legend>Logo</legend>
        <div className="logo-options">
          {([['picture', 'Picture'], ['text', 'TSM in letters'], ['none', 'No logo']] as const).map(([value, name]) => (
            <label key={value} className="check">
              <input type="radio" name="logo" checked={look.logo === value} onChange={() => changeLook({ logo: value })} />{name}
            </label>
          ))}
        </div>
        {look.logo === 'picture' && (
          <div className="picture">
            <div className="logo-box">{picture.url ? <img src={picture.url} alt="The email logo" /> : 'No logo yet'}</div>
            <div>
              <div className="buttons-row">
                <label className="button file"><Icon name="upload" size={14} />{picture.kind === 'own' ? 'Change' : 'Upload a logo'}
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => {
                    void chooseLogo(e.target.files?.[0]);
                    e.target.value = '';
                  }} />
                </label>
                {picture.kind === 'own' && <button type="button" onClick={removeLogo}><Icon name="trash" size={14} />Remove</button>}
              </div>
              <small>
                {picture.kind === 'own' ? 'Only for emails. It saves as soon as you choose it.'
                  : picture.kind === 'company' ? 'Now the company logo. Upload one to use another in emails.'
                    : 'Without one, TSM is written in letters.'}
              </small>
            </div>
          </div>
        )}
        {look.logo !== 'none' && (
          <small>
            {look.logo === 'picture'
              ? 'Spam filters take off about 1.5 points out of 10 for a picture in a short email. TSM in letters looks almost the same and scores 10/10.'
              : 'Scores best with spam filters, and shows even where pictures are blocked.'}
          </small>
        )}
      </fieldset>
    </>
  );
}
