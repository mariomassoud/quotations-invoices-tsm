// Reads a store or client list saved from the Total Site Management system.
type Row = Record<string, unknown>;

const FIELDS = ['id', 'name', 'locationKey', 'addressStreet', 'addressStreet2', 'addressCity', 'addressState',
  'addressZip', 'locationPhone', 'locationPocName', 'locationPocPhone', 'associatedClients', 'email', 'phone'];

export function readImport(fileName: string, content: string): Row[] {
  let data: unknown;
  try {
    data = JSON.parse(content.replace(/^\ufeff/, ''));
  } catch {
    throw new Error(`${fileName} isn't the right kind of file. Save the page from your system again, as it opens in the browser.`);
  }
  const body = (data ?? {}) as Row;
  const rows = Array.isArray(data) ? data as Row[] : body.payload;
  if (!Array.isArray(rows)) {
    throw new Error(`${fileName} has no list in it. Sign in to your system first, then open and save the page again.`);
  }
  if ((body.meta as Row | undefined)?.hasNextPage) {
    throw new Error(`${fileName} only has part of the list. Make sure the address ends with fetchAll=true.`);
  }
  // Clients have a list of stores, and stores have a location key
  const known = (rows as Row[]).filter((row) => typeof row?.locationKey === 'string' || Array.isArray(row?.associatedStores));
  if (!known.length) throw new Error(`No stores or clients were found in ${fileName}.`);
  return known.map((row) => Object.fromEntries(FIELDS.map((name) => [name, row[name]])));
}
