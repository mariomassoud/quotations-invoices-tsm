// The shapes the reader needs. The reader itself (parseJob.ts, parseDetails.ts, address.ts) is a copy
// of the one in frontend/lib, so pasted text and Gmail are read the same way. To change it, edit the
// front end's files and run: npm run reading (an automatic check fails while the copies differ).
export interface Item {
  description: string;
  quantity: string;
  price: string;
}

export interface Part {
  title: string;
  findings: string;
  note: string;
  scope: string;
  items: Item[];
}

export interface Option {
  label: string;
  sign: '+' | '-';
  kind: 'percent' | 'amount';
  value: string;
}

export interface Client {
  id: number;
  name: string;
  invoice_code: string | null;
  other_names?: string[];
  domains?: string[];
}
