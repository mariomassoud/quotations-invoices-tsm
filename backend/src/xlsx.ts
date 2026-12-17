// A small Excel file writer: cells, styles, merged cells, formulas and one picture. An .xlsx file
// is a zip of XML files, so this needs no extra package.
import { deflateRawSync } from 'node:zlib';

export interface CellStyle {
  font?: string;
  size?: number;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  color?: string; // "104861"
  fill?: string;
  border?: string; // the sides that have a line: any of "ltrb"
  align?: 'left' | 'center' | 'right';
  vertical?: 'top' | 'center';
  wrap?: boolean;
  indent?: number;
  format?: string; // such as "#,##0.00"
}

interface Formula {
  formula: string;
  result: string; // shown until Excel works it out again
}
export type Value = string | { number: string } | Formula | null;

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACKAGE = 'http://schemas.openxmlformats.org/package/2006';
const DRAWING = 'http://schemas.openxmlformats.org/drawingml/2006';
const EMU = 9525; // Excel's measure for pictures: this many to a pixel

const xml = (text: string) => text
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export class Workbook {
  private readonly cells = new Map<number, Map<string, string>>();
  private readonly heights = new Map<number, number>();
  private readonly merges: string[] = [];
  private readonly fonts: string[] = [];
  private readonly fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  private readonly borders: string[] = [];
  private readonly formats: string[] = [];
  private readonly styles: string[] = [];
  private picture: { png: Buffer; column: number; offset: number; width: number; height: number } | null = null;

  constructor(private readonly name: string, private readonly widths: number[]) {
    this.style({});
  }

  private index(list: string[], item: string) {
    if (!list.includes(item)) list.push(item);
    return list.indexOf(item);
  }

  private style(s: CellStyle): number {
    const font = this.index(this.fonts, `<font>${s.bold ? '<b/>' : ''}${s.italic ? '<i/>' : ''}${s.underline ? '<u/>' : ''
    }<sz val="${s.size ?? 10}"/><color rgb="FF${s.color ?? '000000'}"/><name val="${s.font ?? 'Times New Roman'}"/></font>`);
    const fill = s.fill
      ? this.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="FF${s.fill}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
    const side = (name: string) => (s.border?.includes(name[0])
      ? `<${name} style="thin"><color rgb="FF000000"/></${name}>` : `<${name}/>`);
    const border = this.index(this.borders, `<border>${['left', 'right', 'top', 'bottom'].map(side).join('')}<diagonal/></border>`);
    const format = s.format ? 164 + this.index(this.formats, s.format) : 0;
    const align = [
      s.align && `horizontal="${s.align}"`, `vertical="${s.vertical ?? 'center'}"`, s.wrap && 'wrapText="1"', s.indent && `indent="${s.indent}"`,
    ].filter(Boolean).join(' ');
    return this.index(this.styles, `<xf numFmtId="${format}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0" `
      + `applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment ${align}/></xf>`);
  }

  set(column: string, row: number, value: Value, style: CellStyle = {}) {
    const at = `r="${column}${row}" s="${this.style(style)}"`;
    let cell = `<c ${at}/>`;
    if (typeof value === 'string') {
      if (value) cell = `<c ${at} t="inlineStr"><is><t xml:space="preserve">${xml(value)}</t></is></c>`;
    } else if (value && 'number' in value) cell = `<c ${at}><v>${value.number}</v></c>`;
    else if (value) cell = `<c ${at}><f>${xml(value.formula)}</f><v>${value.result}</v></c>`;
    if (!this.cells.has(row)) this.cells.set(row, new Map());
    this.cells.get(row)!.set(column, cell);
  }

  /** The same style on every cell from one column to another, with the value in the first. */
  span(from: string, to: string, row: number, value: Value, style: CellStyle = {}, merge = true) {
    for (let code = from.charCodeAt(0); code <= to.charCodeAt(0); code += 1) {
      this.set(String.fromCharCode(code), row, code === from.charCodeAt(0) ? value : null, style);
    }
    if (merge && from !== to) this.merge(`${from}${row}:${to}${row}`);
  }

  merge(range: string) {
    this.merges.push(range);
  }

  height(row: number, points: number) {
    this.heights.set(row, points);
  }

  image(png: Buffer, column: number, offset: number, width: number, height: number) {
    this.picture = { png, column, offset, width, height };
  }

  build(options: { paper: 'letter' | 'a4'; repeatRow: number; lastRow: number }): Buffer {
    const rows = [...new Set([...this.cells.keys(), ...this.heights.keys()])].sort((a, b) => a - b).map((row) => {
      const height = this.heights.get(row);
      const cells = [...(this.cells.get(row) ?? new Map<string, string>())].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, cell]) => cell);
      return `<row r="${row}"${height ? ` ht="${height}" customHeight="1"` : ''}>${cells.join('')}</row>`;
    });
    const list = (tag: string, items: string[]) => `<${tag} count="${items.length}">${items.join('')}</${tag}>`;
    const sheetName = `'${this.name.replace(/[[\]:*?/\\']/g, ' ').slice(0, 31)}'`;
    const pic = this.picture;
    const relation = (id: number, type: string, target: string) => `<Relationship Id="rId${id}" Type="${DOC}/${type}" Target="${target}"/>`;
    const relations = (...items: string[]) => `${HEAD}<Relationships xmlns="${PACKAGE}/relationships">${items.join('')}</Relationships>`;
    const type = (path: string, kind: string) => `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.${kind}+xml"/>`;

    const files: [string, string | Buffer][] = [
      ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>`
        + `<Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/>${
          type('xl/workbook.xml', 'spreadsheetml.sheet.main')}${type('xl/worksheets/sheet1.xml', 'spreadsheetml.worksheet')}${
          type('xl/styles.xml', 'spreadsheetml.styles')}${pic ? type('xl/drawings/drawing1.xml', 'drawing') : ''}</Types>`],
      ['_rels/.rels', relations(relation(1, 'officeDocument', 'xl/workbook.xml'))],
      ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${DOC}"><sheets><sheet name="${xml(sheetName.slice(1, -1))}" sheetId="1" r:id="rId1"/></sheets>`
        + `<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">${xml(sheetName)}!$A$1:$E$${options.lastRow}</definedName>`
        + `<definedName name="_xlnm.Print_Titles" localSheetId="0">${xml(sheetName)}!$${options.repeatRow}:$${options.repeatRow}</definedName></definedNames>`
        + '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>'],
      ['xl/_rels/workbook.xml.rels', relations(relation(1, 'worksheet', 'worksheets/sheet1.xml'), relation(2, 'styles', 'styles.xml'))],
      ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${MAIN}">${this.formats.length
        ? list('numFmts', this.formats.map((code, n) => `<numFmt numFmtId="${164 + n}" formatCode="${xml(code)}"/>`)) : ''
      }${list('fonts', this.fonts)}${list('fills', this.fills)}${list('borders', this.borders)
      }<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>${list('cellXfs', this.styles)
      }<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
      ['xl/worksheets/sheet1.xml', `${HEAD}<worksheet xmlns="${MAIN}" xmlns:r="${DOC}"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>`
        + '<sheetViews><sheetView showGridLines="0" workbookViewId="0"/></sheetViews><sheetFormatPr defaultRowHeight="15"/>'
        + `<cols>${this.widths.map((width, n) => `<col min="${n + 1}" max="${n + 1}" width="${width}" customWidth="1"/>`).join('')}</cols>`
        + `<sheetData>${rows.join('')}</sheetData>${this.merges.length ? list('mergeCells', this.merges.map((ref) => `<mergeCell ref="${ref}"/>`)) : ''}`
        + '<printOptions horizontalCentered="1"/><pageMargins left="0.25" right="0.25" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>'
        + `<pageSetup paperSize="${options.paper === 'a4' ? 9 : 1}" orientation="portrait" fitToWidth="1" fitToHeight="0"/>${pic ? '<drawing r:id="rId1"/>' : ''}</worksheet>`],
    ];
    if (pic) {
      files.push(
        ['xl/worksheets/_rels/sheet1.xml.rels', relations(relation(1, 'drawing', '../drawings/drawing1.xml'))],
        ['xl/drawings/_rels/drawing1.xml.rels', relations(relation(1, 'image', '../media/logo.png'))],
        ['xl/drawings/drawing1.xml', `${HEAD}<xdr:wsDr xmlns:xdr="${DRAWING}/spreadsheetDrawing" xmlns:a="${DRAWING}/main"><xdr:oneCellAnchor>`
          + `<xdr:from><xdr:col>${pic.column}</xdr:col><xdr:colOff>${pic.offset * EMU}</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>${4 * EMU}</xdr:rowOff></xdr:from>`
          + `<xdr:ext cx="${pic.width * EMU}" cy="${pic.height * EMU}"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo" descr="Company logo"/>`
          + '<xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'
          + `<xdr:blipFill><a:blip xmlns:r="${DOC}" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>`
          + `<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${pic.width * EMU}" cy="${pic.height * EMU}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>`
          + '</xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>'],
        ['xl/media/logo.png', pic.png],
      );
    }
    return zip(files.map(([path, content]) => [path, Buffer.from(content as string)]));
  }
}

// Zip -----------------------------------------------------------------------

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(data: Buffer): number {
  let c = 0xffffffff;
  for (const byte of data) c = CRC[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: [string, Buffer][]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [path, data] of files) {
    const name = Buffer.from(path);
    const packed = deflateRawSync(data);
    const about = Buffer.alloc(26);
    about.writeUInt16LE(20, 0); // zip version
    about.writeUInt16LE(8, 4); // deflate
    about.writeUInt16LE(0x21, 8); // 1 January 1980: the date isn't used
    about.writeUInt32LE(crc32(data), 10);
    about.writeUInt32LE(packed.length, 14);
    about.writeUInt32LE(data.length, 18);
    about.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), about, name, packed);
    const end = Buffer.alloc(14);
    end.writeUInt32LE(offset, 10);
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), about, end, name);
    offset += 30 + name.length + packed.length;
  }
  const list = Buffer.concat(directory);
  const close = Buffer.alloc(22);
  close.write('PK\x05\x06', 'latin1');
  close.writeUInt16LE(files.length, 8);
  close.writeUInt16LE(files.length, 10);
  close.writeUInt32LE(list.length, 12);
  close.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, list, close]);
}
