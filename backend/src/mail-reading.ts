// Reading emails for quotations from Gmail: the proposal in a reply draft, and the work order PDF in the thread.
// Nothing here talks to Gmail, so all of it can be checked with sample emails.

const ENTITIES: Record<string, string> = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'" };
const decode = (text: string) => text
  .replace(/&(nbsp|amp|lt|gt|quot|apos|#39);/g, (_, name: string) => ENTITIES[name])
  .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
  .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)));

/** Marks the note the app puts at the top of a draft, so it can find and take it out again. */
export const NOTE_MARK = 'TSM Quotes:';

/** The note at the top of a draft that says what to fix. Gmail keeps the text when the draft is edited. */
export function noteHtml(problems: string[]): string {
  const escape = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return `<div style="margin:0 0 16px;padding:10px 12px;border:1px solid #f0b429;border-radius:6px;background:#fff8e1;font-family:Arial,sans-serif;font-size:13px;color:#5c4400">`
    + `<b>${NOTE_MARK}</b> the quotation was not made. ${problems.map(escape).join(' ')} `
    + 'Fix it, delete this note, and close the draft: the quotation is made again.</div>';
}

/** Takes the app's note out of a draft, wherever Gmail moved it. */
export function withoutNote(html: string): string {
  return html.replace(/<div[^>]*>\s*<b>TSM Quotes:<\/b>[\s\S]*?(?:add the label Make quote again|the quotation is made again)\.\s*<\/div>/gi, '');
}

/** True while the draft still has the app's note. */
export function hasNote(html: string | null | undefined): boolean {
  return Boolean(html && html.includes(NOTE_MARK));
}

/** The words of the draft itself: without the earlier emails it quotes, the signature or the app's note. */
export function draftText(html: string | null | undefined, text: string | null | undefined): string {
  if (html) {
    let body = withoutNote(html);
    const cut = body.search(/<(?:div|blockquote)[^>]*class="[^"]*gmail_(?:quote|signature|attr)/i);
    if (cut >= 0) body = body.slice(0, cut);
    body = body
      .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(?:div|p|li|tr|h\d|table)>/gi, '\n')
      // Gmail puts each line in its own block: a block starts a new line only after text on the same line
      .replace(/<(?:div|p|li|tr|h\d)\b[^>]*>/gi, '\u0001')
      .replace(/<\/t[dh]>/gi, '\t')
      .replace(/<[^>]+>/g, '')
      .replace(/(^|\n)\u0001+/g, '$1')
      .replace(/\u0001+/g, '\n');
    // A note that Gmail changed too much to take out whole: leave out its line
    return decode(body).split('\n').filter((line) => !line.includes(NOTE_MARK)).join('\n')
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  // Only plain text: stop at "On Thu, Dec 17, 2026 at 11:41 AM Nicole <...> wrote:" or the first quoted line
  const lines = (text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const kept: string[] = [];
  for (let n = 0; n < lines.length; n += 1) {
    const line = lines[n];
    const reply = /^On .+/.test(line) && /wrote:\s*$/.test(`${line} ${lines[n + 1] ?? ''}`);
    if (reply || /^>/.test(line) || /^-- ?$/.test(line) || line.includes(NOTE_MARK)) break;
    kept.push(line);
  }
  return kept.join('\n').trim();
}

export interface PdfItem {
  text: string;
  x: number; // left edge, in points from the left of the page
  y: number; // baseline, in points from the bottom of the page
  width: number;
}

/**
 * The text of a PDF page with each column kept together. Work orders put the store's address next to
 * ours; read straight across, their lines would be mixed. Pieces that start at the same place and
 * follow each other closely form one block; blocks are read top to bottom, then left to right.
 * A block holding our own company name is left out.
 */
export function pdfLines(items: PdfItem[], ownName = ''): string {
  // Pieces on the same line next to each other become one piece
  const sorted = items.filter((item) => item.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x);
  const pieces: PdfItem[] = [];
  for (const item of sorted) {
    const last = pieces[pieces.length - 1];
    if (last && Math.abs(last.y - item.y) < 2 && item.x - (last.x + last.width) < 6 && item.x >= last.x) {
      last.text += (item.x - (last.x + last.width) > 1 ? ' ' : '') + item.text;
      last.width = item.x + item.width - last.x;
    } else pieces.push({ ...item, text: item.text });
  }

  // Blocks: pieces starting at about the same place, each line close under the one before
  const blocks: PdfItem[][] = [];
  for (const piece of pieces) {
    const block = blocks.find((one) => {
      const last = one[one.length - 1];
      return Math.abs(one[0].x - piece.x) <= 4 && last.y - piece.y > 0 && last.y - piece.y < 16;
    });
    if (block) block.push(piece);
    else blocks.push([piece]);
  }
  blocks.sort((a, b) => b[0].y - a[0].y || a[0].x - b[0].x);

  const own = ownName.toLowerCase().replace(/[,\s]+(?:llc|inc|corp|ltd|co)\.?\s*$/i, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const isOurs = (block: PdfItem[]) => own.length >= 5
    && block.some((piece) => piece.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').includes(own));
  return blocks.filter((block) => !isOurs(block))
    .map((block) => block.map((piece) => piece.text.trim()).join('\n'))
    .join('\n\n');
}
