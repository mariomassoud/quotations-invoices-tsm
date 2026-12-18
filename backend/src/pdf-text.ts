// The text of a PDF, such as a work order attached to an email. A scanned PDF (a picture of paper) has none.
import { type PdfItem, pdfLines } from './mail-reading';

type Unpdf = typeof import('unpdf');
// unpdf comes only as a modern (ES) module, which this CommonJS back end has to load this way
const loadUnpdf = new Function('return import("unpdf")') as () => Promise<Unpdf>;

export async function pdfText(file: Buffer | Uint8Array, ownName = '', mostPages = 3): Promise<string> {
  const { getDocumentProxy } = await loadUnpdf();
  const pdf = await getDocumentProxy(new Uint8Array(file));
  const pages: string[] = [];
  for (let n = 1; n <= Math.min(pdf.numPages, mostPages); n += 1) {
    const page = await pdf.getPage(n);
    const { items } = await page.getTextContent();
    const pieces: PdfItem[] = [];
    for (const item of items) {
      if (!('str' in item) || !item.str.trim()) continue;
      pieces.push({ text: item.str, x: item.transform[4], y: item.transform[5], width: item.width });
    }
    pages.push(pdfLines(pieces, ownName));
  }
  await pdf.cleanup?.();
  return pages.join('\n\n');
}
