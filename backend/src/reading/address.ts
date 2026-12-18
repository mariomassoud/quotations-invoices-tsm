// American addresses. They are saved the way they print:
//   1710 Main St, Apt 5101
//   Houston, TX 77002

export interface Address {
  street: string;
  unit: string;
  city: string;
  state: string;
  zip: string;
}

// In order of abbreviation, the way the list shows them
export const STATES: [string, string][] = [
  ['AK', 'Alaska'], ['AL', 'Alabama'], ['AR', 'Arkansas'], ['AZ', 'Arizona'], ['CA', 'California'],
  ['CO', 'Colorado'], ['CT', 'Connecticut'], ['DC', 'District of Columbia'], ['DE', 'Delaware'],
  ['FL', 'Florida'], ['GA', 'Georgia'], ['HI', 'Hawaii'], ['IA', 'Iowa'], ['ID', 'Idaho'], ['IL', 'Illinois'],
  ['IN', 'Indiana'], ['KS', 'Kansas'], ['KY', 'Kentucky'], ['LA', 'Louisiana'], ['MA', 'Massachusetts'],
  ['MD', 'Maryland'], ['ME', 'Maine'], ['MI', 'Michigan'], ['MN', 'Minnesota'], ['MO', 'Missouri'],
  ['MS', 'Mississippi'], ['MT', 'Montana'], ['NC', 'North Carolina'], ['ND', 'North Dakota'],
  ['NE', 'Nebraska'], ['NH', 'New Hampshire'], ['NJ', 'New Jersey'], ['NM', 'New Mexico'], ['NV', 'Nevada'],
  ['NY', 'New York'], ['OH', 'Ohio'], ['OK', 'Oklahoma'], ['OR', 'Oregon'], ['PA', 'Pennsylvania'],
  ['PR', 'Puerto Rico'], ['RI', 'Rhode Island'], ['SC', 'South Carolina'], ['SD', 'South Dakota'],
  ['TN', 'Tennessee'], ['TX', 'Texas'], ['UT', 'Utah'], ['VA', 'Virginia'], ['VT', 'Vermont'],
  ['WA', 'Washington'], ['WI', 'Wisconsin'], ['WV', 'West Virginia'], ['WY', 'Wyoming'],
];
const CODES = new Set(STATES.map(([code]) => code));
const UNIT = /^(.*\S?)[,\s]+((?:apt|apartment|suite|ste|unit|bldg|building|floor|fl|room|rm)\.?\s+(?:[\w-]*\d[\w-]*|[a-z])|#\s*[\w-]+)$/i;

export function writeAddress(address: Address): string {
  const [street, unit, city, state, zip] =
    [address.street, address.unit, address.city, address.state, address.zip].map((value) => value.trim());
  const place = [state, zip].filter(Boolean).join(' ');
  return [
    [street, unit].filter(Boolean).join(', '),
    [city, place].filter(Boolean).join(', '),
  ].filter(Boolean).join('\n');
}

export function readAddress(text: string): Address {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const address: Address = { street: '', unit: '', city: '', state: '', zip: '' };

  // The last line is the city line if it ends in a state or ZIP code, or is just a name
  const last = lines[lines.length - 1] ?? '';
  const match = /^(.*?)[,\s]*(?:\b([A-Za-z]{2}))?[,\s]*(\d{5}(?:-\d{4})?)?$/.exec(last);
  const state = match?.[2]?.toUpperCase() ?? '';
  const zip = match?.[3] ?? '';
  const city = match?.[1] ?? '';
  const isState = CODES.has(state) && (zip !== '' || last.includes(',') || !city);
  const onlyCity = lines.length > 1 && !/\d/.test(last);
  if (last && (isState || (zip && (lines.length > 1 || last === zip)))) {
    lines.pop();
    Object.assign(address, isState ? { city, state, zip } : { city: last.slice(0, last.length - zip.length).replace(/[,\s]+$/, ''), zip });
  } else if (onlyCity) {
    lines.pop();
    address.city = last;
  }

  // "123 Main St apt 5" or "123 Main St, Apt 5"
  const first = lines.join(', ');
  const unit = UNIT.exec(first);
  const comma = first.lastIndexOf(',');
  if (unit) {
    address.street = unit[1].replace(/[,\s]+$/, '');
    address.unit = unit[2];
  } else if (comma > 0) {
    address.street = first.slice(0, comma).trim();
    address.unit = first.slice(comma + 1).trim();
  } else {
    address.street = first;
  }
  return address;
}
