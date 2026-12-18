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

export type Kind = 'quotation' | 'increase';

/** What quotations and invoices have in common. */
export interface Job {
  work_order: string;
  date: string;
  store_name: string;
  store_address: string;
  currency: string;
  tax_name: string;
  tax_rate: string;
  parts: Part[];
  options: Option[];
}

export interface Quote extends Job {
  kind: Kind;
  subject: string;
}

export interface Invoice extends Job {
  number: string;
  service_date: string;
  tax_included: boolean;
  quote_ids: number[]; // the quotations it was made from
  notes: string;
}

export interface SavedInvoice {
  id: number;
  client_id: number | null;
  data: Invoice;
  missing: string | null;
}

export interface InvoiceSummary {
  id: number;
  client_id: number | null;
  client: string;
  number: string;
  work_order: string;
  date: string;
  store_name: string;
  store_address: string;
  currency: string;
  total: string;
  missing: string | null;
  emailed_at: string | null; // the last time it was emailed
}

export interface EmailSent {
  at: string;
  by: string;
  to: string[];
  cc: string[];
  files: string[]; // extra files, such as completion pictures
}

/** The name people see and the signature. */
export interface EmailLook {
  name: string;
  title: string;
  phone: string;
  website: string;
  email: string;
  logo: 'picture' | 'text' | 'none'; // text: "TSM" in letters, which spam filters like better than a picture
}

/** What the email window starts with. */
export interface EmailDraft {
  ready: boolean; // false until email is set up
  setup: string | null;
  from: string; // the address
  look: EmailLook;
  logo: 'own' | 'company' | null; // the picture: one uploaded for emails, the company logo, or none
  problem: string | null; // why the invoice can't be sent yet
  file: string;
  addresses: { email: string; note: string }[];
  to: string[];
  cc: string[];
  subject: string;
  message: string;
  sent: EmailSent[]; // newest first
}

export interface SavedQuote {
  id: number;
  client_id: number | null;
  data: Quote;
  missing: string | null;
}

export interface QuoteSummary {
  id: number;
  client_id: number | null;
  client: string;
  contact: string;
  kind: Kind;
  work_order: string;
  date: string;
  subject: string;
  store_name: string;
  store_address: string;
  currency: string;
  total: string;
  parts: { title: string; total: string }[];
  lines: string[];
  missing: string | null;
  invoices: { id: number; number: string }[]; // made from this quotation
}

export interface Totals {
  parts: { lines: string[]; total: string }[];
  subtotal: string;
  options: string[];
  tax: string;
  total: string;
}

export interface ClientDetails {
  name: string;
  contact: string;
  address: string;
  email: string;
  phone: string;
  invoice_code: string | null; // "TH" in INV-TH-078
  invoice_last: number | string; // text while it is being typed
  other_names?: string[]; // "Siteworks Consulting" for Siteworks FM LLC: recognized in pasted text and in Gmail
  domains?: string[]; // "siteworksconsulting.com": an email from this domain is from this client
}

export interface Client extends ClientDetails {
  id: number;
  quotes?: number; // how many quotations, invoices and stores they have, in the list of clients
  invoices?: number;
  stores?: number;
  source_id?: string | null; // set when the client came from the other system
}

export interface StoreDetails {
  number: string;
  name: string;
  address: string;
  phone: string;
  contact: string;
  client_ids: number[];
}

export interface Store extends StoreDetails {
  id: number;
  imported: boolean;
}

export interface Company {
  invoice_phone: string;
  invoice_email: string;
  invoice_contact: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  website: string;
  tax_id: string;
  color: string;
  paper: string;
  currency: string;
  tax_name: string;
  tax_rate: string;
}
