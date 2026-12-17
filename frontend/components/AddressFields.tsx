'use client';

import { useState } from 'react';
import { type Address, STATES, readAddress, writeAddress } from '@/lib/address';

interface Props {
  value: string;
  onChange: (value: string) => void;
  autofill?: boolean; // let the browser suggest your own address
}

export function AddressFields({ value, onChange, autofill = false }: Props) {
  const [typed, setTyped] = useState({ text: value, address: readAddress(value) });
  // The address was changed from outside, for example by picking a store used before
  if (typed.text !== value) setTyped({ text: value, address: readAddress(value) });
  const { address } = typed;

  const field = (name: keyof Address, hint: string) => ({
    'data-a': name,
    value: address[name],
    autoComplete: autofill ? hint : 'off',
    onChange: (event: { target: { value: string } }) => {
      const next = { ...address, [name]: event.target.value };
      const text = writeAddress(next);
      setTyped({ text, address: next });
      onChange(text);
    },
  });
  const zip = address.zip.trim();

  return (
    <div className="wide address">
      <label className="street">Street address<input {...field('street', 'address-line1')} maxLength={160} /></label>
      <label className="unit">Apt, suite, unit (optional)<input {...field('unit', 'address-line2')} maxLength={60} /></label>
      <label className="city">City<input {...field('city', 'address-level2')} maxLength={100} /></label>
      <label className="state">State
        <select {...field('state', 'address-level1')}>
          <option value="">Choose</option>
          {STATES.map(([code, name]) => <option key={code} value={code}>{`${code} - ${name}`}</option>)}
        </select>
      </label>
      <label className="zip">ZIP code<input {...field('zip', 'postal-code')} inputMode="numeric" maxLength={10} /></label>
      {zip.length >= 5 && !/^\d{5}(-\d{4})?$/.test(zip) && (
        <p className="problem">A ZIP code looks like 77002 or 77002-1234.</p>
      )}
    </div>
  );
}
