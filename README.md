# Quotation app

Fill in a form for a work order, get an official quotation as a PDF.

- `frontend/`: Next.js, http://localhost:3100
- `backend/`: NestJS API, http://127.0.0.1:4100/api
- Postgres, port 5544, from `docker-compose.yml`

## Start it

You need Node.js 20.12 or newer, and Docker Desktop running. In VS Code, open this folder, then Terminal > New Terminal.

First time only:

```
npm run setup
```

Every time:

```
npm run db
npm run dev
```

Open http://localhost:3100. Press Ctrl+C in the terminal to stop the app.

### Using your own Postgres instead of Docker

Create an empty database, copy `backend/.env.example` to `backend/.env`, fill in `DATABASE_URL` without the `#` in front, and skip `npm run db`. The tables are created on first start.

## How it works

- **Required for a PDF:** your company name, work order number, date, client, store name and address, and at least one breakdown line. You can save without them.
- **Quotation or INCREASE:** choose one at the top of the form. It is the title of the PDF and part of its file name.
- **Find quotations** by client, type or search on the home page. On the Clients page, the last column opens one client's quotations.
- **Delete quotations** with the bin on a row, or tick several and choose Delete. **Duplicates** (same work order, type, client, store and amounts) are pointed out above the list; you choose which to delete.
- **In the form,** Ctrl+S saves, and Enter in Qty or Price goes to the next line.
- **Client names follow the Total Site Management system.** When a client is renamed there, it changes here with the next update. A client you typed by hand with the same name is joined to it.
- **Clients with different spellings:** capitals, spaces, punctuation and endings like LLC are ignored when matching. For similar names, the Clients page asks whether they are the same company and merges them if you say so.
- **Stores** come from the Total Site Management system. Run `npm run connect`, type the sign-in and restart the app: the list then updates by itself while the app runs, every hour. Or import it by hand on the Stores page from a saved `stores?fetchAll=true` page. Stores are updated, never added twice, and never deleted.
- **Paste a job:** paste the text of a job at the top of the form to fill in the findings, note, scope, breakdown and additionals. It warns you if the totals in the text don't match the lines.
- **Parts:** a job can have as many parts as you need, such as Incurred, Additional and Additional 2, each with its own total.
- **Breakdown:** leave Qty empty for a flat amount, or fill it in for `2 x $120`.
- **Totals** are worked out in this order: breakdowns, then + and − options, then tax.
- **Saved quotations stay editable**, and changes to a client or your company details show up in any PDF you make afterwards. Keep the PDFs you send as your record.
- **PDF text** can use Western European characters (English, Spanish, French and so on). Anything else gives a clear error instead of a broken PDF.

## Where things are

| File | What it does |
|---|---|
| `backend/src/quote.ts` | Checks the forms and works out totals |
| `backend/src/pdf.ts` | The PDF layout |
| `backend/src/database.service.ts` | Connects to Postgres and creates the tables |
| `frontend/components/QuoteForm.tsx` | The quotation form |
| `frontend/app/globals.css` | Colors and layout of the screens, with the same values as the Total Site Management system, light and dark |
| `frontend/components/Nav.tsx` | The top bar and menu |
| `frontend/components/DataTable.tsx` | The lists: sorting, pages and scrolling |

Check the totals and the PDF with `npm test`.

## Before it goes online

There is no login yet, so both parts only accept connections from your own computer. Don't put it on a public server until login and HTTPS are added.
