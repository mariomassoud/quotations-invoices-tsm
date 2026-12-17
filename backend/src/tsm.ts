// Turns the store and client lists of the Total Site Management system into this app's format.
import { asRow, text } from './quote';

type Row = Record<string, unknown>;

const STATES: Record<string, string> = Object.fromEntries((
  'AK Alaska,AL Alabama,AR Arkansas,AZ Arizona,CA California,CO Colorado,CT Connecticut,DC District of Columbia,'
  + 'DE Delaware,FL Florida,GA Georgia,HI Hawaii,IA Iowa,ID Idaho,IL Illinois,IN Indiana,KS Kansas,KY Kentucky,'
  + 'LA Louisiana,MA Massachusetts,MD Maryland,ME Maine,MI Michigan,MN Minnesota,MO Missouri,MS Mississippi,'
  + 'MT Montana,NC North Carolina,ND North Dakota,NE Nebraska,NH New Hampshire,NJ New Jersey,NM New Mexico,'
  + 'NV Nevada,NY New York,OH Ohio,OK Oklahoma,OR Oregon,PA Pennsylvania,PR Puerto Rico,RI Rhode Island,'
  + 'SC South Carolina,SD South Dakota,TN Tennessee,TX Texas,UT Utah,VA Virginia,VT Vermont,WA Washington,'
  + 'WI Wisconsin,WV West Virginia,WY Wyoming'
).split(',').flatMap((entry) => {
  const code = entry.slice(0, 2);
  return [[code.toLowerCase(), code], [entry.slice(3).toLowerCase(), code]];
}));

/** Two lines, the way addresses print: "900 Pine St, Suite 3" and "Orlando, FL 32801". */
function address(row: Row): string {
  const part = (name: string) => text(row[name], 200).replace(/\s+/g, ' ');
  const state = part('addressState');
  const place = [STATES[state.toLowerCase()] ?? state, part('addressZip')].filter(Boolean).join(' ');
  return [
    [part('addressStreet'), part('addressStreet2')].filter(Boolean).join(', '),
    [part('addressCity'), place].filter(Boolean).join(', '),
  ].filter(Boolean).join('\n');
}

/** The system keeps "+18775550123"; people write "(877) 555-0123". Other numbers stay as they are. */
export function phone(value: unknown): string {
  const raw = text(value, 60);
  const match = /^\+1(\d{3})(\d{3})(\d{4})$/.exec(raw);
  return match ? `(${match[1]}) ${match[2]}-${match[3]}` : raw;
}

export function fromTsm(rows: Row[]): { clients: Row[]; stores: Row[] } {
  const clients: Row[] = [];
  const stores: Row[] = [];
  for (const row of rows) {
    if (typeof row.locationKey === 'string') {
      const links = Array.isArray(row.associatedClients) ? row.associatedClients.map(asRow) : [];
      stores.push({
        source_id: row.id,
        number: row.locationKey,
        name: row.name,
        address: address(row),
        phone: phone(row.locationPhone),
        contact: [text(row.locationPocName, 100), phone(row.locationPocPhone)].filter(Boolean).join(', '),
        clients: links.map((client) => ({ source_id: client.id, name: client.name })),
      });
    } else {
      clients.push({
        source_id: row.id, name: row.name, address: address(row), email: row.email, phone: phone(row.phone),
      });
    }
  }
  return { clients, stores };
}
