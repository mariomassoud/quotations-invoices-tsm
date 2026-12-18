import { Injectable } from '@nestjs/common';
import { PDFDocument } from 'pdf-lib';
import { DatabaseService } from './database.service';
import { Company, asRow, cleanCompany, fail } from './quote';

const DEFAULTS: Company = {
  name: '', address: '', phone: '', email: '', website: '', tax_id: '',
  color: '#1f5c4d', paper: 'letter', currency: 'USD', tax_name: 'Sales tax', tax_rate: '0',
  invoice_phone: '(281) 301-5620', invoice_email: 'accounting@totalsitemanagement.com',
  invoice_contact: 'Mario at (281) 301-5208 or mario@totalsitemanagement.com',
};
const PNG_START = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Reads { png: "<base64>" } and checks that it really is a PNG picture of a sensible size. */
export async function readPng(body: unknown): Promise<Buffer> {
  const { png } = asRow(body);
  const image = Buffer.from(typeof png === 'string' ? png : '', 'base64');
  const isPng = image.length > 24 && image.subarray(0, 8).equals(PNG_START);
  if (!isPng || image.readUInt32BE(16) > 4000 || image.readUInt32BE(20) > 4000) {
    fail("That picture can't be used as a logo. Try another file.");
  }
  try {
    await (await PDFDocument.create()).embedPng(image);
  } catch {
    fail("That picture can't be used as a logo. Try another file.");
  }
  return image;
}

@Injectable()
export class CompanyService {
  constructor(private readonly db: DatabaseService) {}

  async get(): Promise<Company> {
    const [row] = await this.db.query<{ details: Partial<Company> }>('SELECT details FROM company');
    return { ...DEFAULTS, ...row.details };
  }

  async save(body: unknown): Promise<Company> {
    await this.db.query('UPDATE company SET details = $1', [JSON.stringify(cleanCompany(body))]);
    return this.get();
  }

  async logo(): Promise<Buffer | null> {
    const [row] = await this.db.query<{ logo: Buffer | null }>('SELECT logo FROM company');
    return row.logo;
  }

  /** The front end turns any picture into a PNG before sending it here. */
  async saveLogo(body: unknown) {
    await this.db.query('UPDATE company SET logo = $1', [await readPng(body)]);
  }

  async removeLogo() {
    await this.db.query('UPDATE company SET logo = NULL');
  }
}
