'use client';

import { useRouter } from 'next/navigation';
import { type ChangeEvent, type FormEvent, useEffect, useState } from 'react';
import { AddressFields } from '@/components/AddressFields';
import { type EmailPicture, EmailLookFields, pictureOf } from '@/components/EmailLookFields';
import { GmailQuotes } from '@/components/GmailQuotes';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/PageHeader';
import { Skeleton } from '@/components/Skeleton';
import { Section } from '@/components/Section';
import { api, say, sayError, unsaved } from '@/lib/api';
import { toPng } from '@/lib/picture';
import type { Company, EmailLook } from '@/lib/types';
import { useUnsavedWarning } from '@/lib/useUnsavedWarning';

export default function CompanyPage() {
  const router = useRouter();
  const [form, setForm] = useState<Company | null>(null);
  const [logo, setLogo] = useState('');
  const [look, setLook] = useState<EmailLook | null>(null);
  const [picture, setPicture] = useState<EmailPicture>({ kind: null, url: '' });
  useUnsavedWarning();

  const showLogo = async () => {
    const reply = await fetch('/api/company/logo');
    setLogo(reply.ok ? URL.createObjectURL(await reply.blob()) : '');
  };
  useEffect(() => {
    api<Company>('/company').then(setForm).catch(sayError);
    api<{ look: EmailLook; logo: EmailPicture['kind'] }>('/email/look').then((saved) => {
      setLook(saved.look);
      setPicture(pictureOf(saved.logo));
    }).catch(sayError);
    showLogo().catch(() => undefined);
  }, []);

  if (!form) return <><PageHeader title="Company details" /><Skeleton /></>;

  const field = (name: keyof Company) => ({
    name,
    value: form[name],
    onChange: (event: { target: { value: string } }) => {
      unsaved.now = true;
      setForm({ ...form, [name]: event.target.value });
    },
  });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await api<Company>('/company', 'PUT', form);
      if (look) await api('/email/look', 'PUT', look);
      unsaved.now = false;
      window.dispatchEvent(new Event('company')); // the menu shows the name and logo
      say('Company details saved.');
      router.push('/');
    } catch (error) { sayError(error); }
  };

  const chooseLogo = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      await api('/company/logo', 'PUT', { png: await toPng(file) });
      await showLogo();
      if (picture.kind !== 'own') setPicture(pictureOf('company')); // emails use it while they have none of their own
      window.dispatchEvent(new Event('company'));
      say('Logo saved.');
    } catch (error) { sayError(error); }
    input.value = '';
  };

  const removeLogo = async () => {
    try {
      await api('/company/logo', 'DELETE');
      setLogo('');
      if (picture.kind === 'company') setPicture(pictureOf(null));
      window.dispatchEvent(new Event('company'));
    } catch (error) { sayError(error); }
  };

  return (
    <form className="company" onSubmit={save} autoComplete="off" noValidate>
      <PageHeader title="Company details">
        <button type="submit" className="primary"><Icon name="save" />Save company details</button>
      </PageHeader>
      <div className="cards">
        <Section title="Logo" hint="Top left of every quotation and top right of every invoice. It saves as soon as you choose it.">
          <div className="logo">
            <div className="logo-box">{logo ? <img src={logo} alt="Your current logo" /> : 'No logo yet'}</div>
            <label className="button file"><Icon name="upload" />{logo ? 'Change logo' : 'Choose a logo'}
              <input type="file" accept="image/png,image/jpeg,image/webp" onChange={chooseLogo} />
            </label>
            {logo && <button type="button" className="danger" onClick={removeLogo}><Icon name="trash" />Remove logo</button>}
          </div>
        </Section>

        <Section title="On the quotation" hint="Printed under the logo and at the bottom of each page.">
          <div className="grid">
            <label className="wide">Company name<input {...field('name')} maxLength={200} /></label>
            <AddressFields autofill value={form.address}
              onChange={(address) => field('address').onChange({ target: { value: address } })} />
            <label>Phone<input {...field('phone')} maxLength={60} /></label>
            <label>Email<input {...field('email')} type="email" maxLength={200} /></label>
            <label>Website<input {...field('website')} maxLength={200} /></label>
            <label>Tax ID<input {...field('tax_id')} maxLength={60} /></label>
            <label>Color of titles in the PDF<input {...field('color')} type="color" /></label>
            <label>Paper size
              <select {...field('paper')}><option value="letter">US Letter</option><option value="a4">A4</option></select>
            </label>
          </div>
        </Section>

        <Section title="On the invoice" hint="Company name and address are the same as on the quotation.">
          <div className="grid">
            <label>Phone<input {...field('invoice_phone')} maxLength={60} /></label>
            <label>Email<input {...field('invoice_email')} type="email" maxLength={200} /></label>
            <label className="wide">Contact for questions<input {...field('invoice_contact')} maxLength={200} /></label>
          </div>
        </Section>

        <Section title="Invoice emails" hint="The name people see and the signature below the message. Each email can still be changed before sending.">
          {look
            ? (
              <div className="look-fields">
                <EmailLookFields look={look} picture={picture} onPicture={setPicture}
                  onChange={(changes) => { unsaved.now = true; setLook({ ...look, ...changes }); }} />
              </div>
            )
            : <p className="hint">Loading…</p>}
        </Section>

        <GmailQuotes />

        <Section title="New quotations and invoices" hint="They start with these. With a 0% rate there is no tax line.">
          <div className="grid">
            <label>Tax name<input {...field('tax_name')} maxLength={40} /></label>
            <label>Tax rate %<input {...field('tax_rate')} inputMode="decimal" /></label>
            <label>Currency<input {...field('currency')} maxLength={3} /></label>
          </div>
        </Section>
      </div>
    </form>
  );
}
