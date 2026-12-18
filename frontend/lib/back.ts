// Where Back goes from an invoice or quotation: the list it was opened from, with its filters.
const KEY = (doc: 'invoice' | 'quote') => `quotations-list-${doc}`;
const HOME = { invoice: '/invoices', quote: '/' };

/** Called by the lists each time their address changes. */
export function rememberList(doc: 'invoice' | 'quote') {
  try { sessionStorage.setItem(KEY(doc), window.location.pathname + window.location.search); } catch { /* private window */ }
}

export function listAddress(doc: 'invoice' | 'quote'): string {
  try { return sessionStorage.getItem(KEY(doc)) || HOME[doc]; } catch { return HOME[doc]; }
}
