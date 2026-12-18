# Quotation app

Fill in a form for a work order, get an official quotation or invoice as a PDF.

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
- **Invoices:** choose Create invoice on a quotation, or New invoice to start without one. An invoice is its own copy: changing the quotation afterwards doesn't change it. More quotations, such as an increase, can be added to the same invoice.
- **Invoice numbers** fill in by themselves: `INV-`, the client's code, then one more than the highest number used. Set the code and the last number used outside the app with Edit client. A number can't be used twice.
- **On the invoice:** the phone, email and contact line are under Company details. "Sales Taxes included" is printed unless you untick it or there is a tax rate.
- **Delete quotations** with the bin on a row, or tick several and choose Delete. **Duplicates** (same work order, type, client, store and amounts) are pointed out above the list; you choose which to delete.
- **In the form,** Ctrl+S saves, and Enter in Qty or Price goes to the next line. Back goes to the list you came from, with its filters.
- **Client names follow the Total Site Management system.** When a client is renamed there, it changes here with the next update. A client you typed by hand with the same name is joined to it.
- **Clients with different spellings:** capitals, spaces, punctuation and endings like LLC are ignored when matching. For similar names, the Clients page asks whether they are the same company and merges them if you say so.
- **Stores** come from the Total Site Management system. Run `npm run connect`, type the sign-in and restart the app: the list then updates by itself while the app runs, every hour. Or import it by hand on the Stores page from a saved `stores?fetchAll=true` page. Stores are updated, never added twice, and never deleted.
- **Paste a job:** paste the text of a job at the top of the form to fill in the findings, note, scope, breakdown and additionals. It warns you if the totals in the text don't match the lines.
- **Paste box:** it also finds the work order number, invoice number, store name and address, and the client when the text shows who it is. A saved store's name or number is enough to fill in its address. A whole invoice copied from Excel works too.
- **PDF or Excel:** Download Excel makes the same invoice as an .xlsx file. Its amounts and total are formulas. Changes made in that file don't come back to the app.
- **Reset** empties an invoice to start it over. A saved invoice keeps its number and date, and only changes when you save it.
- **Invoice sheet:** an invoice opens as the page that prints, and every cell can be typed in. Paste rows from Excel, move with Enter and the arrow keys, and type sums such as `=2*120` in Qty or Unit price. Form shows the same invoice field by field.
- **Parts:** a job can have as many parts as you need, such as Incurred, Additional and Additional 2, each with its own total.
- **Breakdown:** leave Qty empty for a flat amount, or fill it in for `2 x $120`.
- **Totals** are worked out in this order: breakdowns, then + and − options, then tax.
- **Saved quotations stay editable**, and changes to a client or your company details show up in any PDF you make afterwards. Keep the PDFs you send as your record.
- **Dates:** the Date button above the invoices shows one day (click it on the little calendar, where a dot marks days with invoices), a quick choice such as Today, Last week or This month, or any From and To dates. A line under it adds up those invoices and compares them with the same days just before; for one day it also offers a new invoice dated that day. The cards then count Emailed, Not emailed and Incomplete for those dates. The dates stay in the address, so Back keeps them.
- **Email an invoice:** choose Email on the invoice, or the envelope on its row in the list. Tick the addresses to send to; the ones used for that client before are on the list, and the ones used last time are ticked. Type another address to add it. The subject and message can be changed before sending; the signature and logo are added below the message. The name people see and the signature are set under Invoice emails on Company details; Edit under Name and signature changes them for one email, or makes the change the standard too. The logo there can be a picture (upload one just for emails, or the company logo is used), TSM in letters, or none; spam filters trust short emails without a picture a little more. The × next to an address takes it off the list for that client; one from the client details is taken out of them too, after asking. The PDF is always attached, the Excel file if you tick it. Attach files adds more, such as completion pictures (up to about 17 MB together, the most Gmail takes in one email); large photos are made smaller by themselves. The list shows when each invoice was emailed, and Not emailed shows the ones still to send. Sent emails are in the Sent folder of the Gmail account.
- **PDF text** can use Western European characters (English, Spanish, French and so on). Anything else gives a clear error instead of a broken PDF.

## Where things are

| File | What it does |
|---|---|
| `backend/src/quote.ts` | Checks the forms and works out totals |
| `backend/src/pdf.ts` | The PDF layout |
| `backend/src/invoice-pdf.ts` | The invoice layout |
| `backend/src/invoice-xlsx.ts` | The same layout as an Excel file |
| `frontend/components/InvoiceSheet.tsx` | The invoice sheet |
| `frontend/lib/parseDetails.ts` | Finds numbers, client and store in pasted text |
| `backend/src/mail.ts` | The invoice email: subject, message and signature |
| `backend/src/email.service.ts` | Sends invoices through Gmail and remembers the addresses |
| `frontend/components/EmailDialog.tsx` | The email window |
| `backend/src/gmail-quotes.service.ts` | Makes quotations from Gmail reply drafts |
| `backend/src/reading/` | A copy of the text reader in `frontend/lib`, for the Gmail quotations. After changing `parseJob.ts`, `parseDetails.ts` or `address.ts` in `frontend/lib`, run `npm run reading` |
| `backend/src/auth.service.ts` | Sign-in, and locking everything behind it |
| `live.sh`, `docker-compose.live.yml`, `Caddyfile` | Running it on a server |
| `backend/src/database.service.ts` | Connects to Postgres and creates the tables |
| `frontend/components/QuoteForm.tsx` | The form for quotations and invoices |
| `frontend/app/globals.css` | Colors and layout of the screens, with the same values as the Total Site Management system, light and dark |
| `frontend/components/Nav.tsx` | The top bar and menu |
| `frontend/components/DataTable.tsx` | The lists: sorting, pages and scrolling |

Check the totals and the PDF with `npm test`.

## Email

Invoices are sent through Google Workspace (Gmail), from accounting@totalsitemanagement.com.

1. **App password.** Sign in to Google with the account that will send, open https://myaccount.google.com/apppasswords, name it "Quotation app" and copy the 16 letters. It needs 2-Step Verification on that account. If the page says app passwords are not available, the Google Workspace admin has to allow them.
2. **From address.** If you sign in with another account than accounting@totalsitemanagement.com, add accounting@ in that Gmail under Settings, Accounts, "Send mail as". Otherwise Gmail sends from the account itself.
3. **Save it.** Online: `bash live.sh email`. On your computer: `npm run email`, then restart the app. Both try the sign-in once, without sending anything.

A new app password is needed when the Google password changes. Make one and run the same command again. The name people see and the signature are changed in the email window itself; the ones it starts with are in `backend/src/mail.ts`.

## Quotations from Gmail

The app looks at your Gmail drafts about once a minute. It never sends anything.

1. In the work order conversation, click **Reply** and write the proposal or the increase, with its breakdown and total. A greeting, a line like "Please find our increase request below" and your sign-off are left out of the quotation. PROPOSAL: or INCREASE: at the top still work.
2. Close the draft.
3. About 2 minutes after the draft last changed, the quotation PDF is attached to it. Open the draft, check it and send it yourself. **Check Gmail now** in **Company details** does it right away.

Only reply drafts with a breakdown and a total get a quotation; other drafts are left alone, and so are drafts saved before the Gmail account was set up. Changing a draft and closing it again updates the same quotation and replaces the PDF. It is an increase when the draft says so ("INCREASE:" or "our increase request"), otherwise a quotation.

The work order number comes from the subject, the store from the work order PDF in the conversation, and the client from the PDF, the subject or the sender's email address. A client known under another name or with its own email domain (for example Siteworks FM and siteworksconsulting.com) is recognized once that is added under **Other names** and **Email domains** of the client.

If something is missing, a yellow note at the top of the draft says what. Fix it, delete the note and close the draft. Scanned work orders (pictures, not text) can't be read.

It reads its own Gmail account, which can be another one than the one sending invoices. Make an app password for that account (as under Email above), then run `npm run gmail` on your computer, or `bash live.sh gmail` online, and restart the app. It needs IMAP on in that Gmail (Settings, Forwarding and POP/IMAP). **Company details** shows the last check and what was made. To turn it off, put `GMAIL_QUOTES=off` in `.env`. Dates use Houston time; another zone goes in `TIME_ZONE`.

## Sign-in

On your own computer the app is open until you add the first person. Then everyone has to sign in. With the app set up, run `npm run user` and type an email, a name and a password. Run it again to add someone, give a new password or remove someone. Online it always needs a sign-in. Everyone can change their own password with **Change password** in the menu. If someone forgot theirs, `npm run user` (online: `bash live.sh user`) gives a new one.

## Put it online

Everything runs on one Linux server: the app, its database, HTTPS and a daily backup. The steps use Amazon Lightsail and the address quotes.totalsitemanagement.com.

1. **Server.** In Lightsail create an instance: Virginia, Linux, OS only, Ubuntu 24.04, 4 GB memory. Under Networking attach a static IP, and in the firewall add HTTPS (port 443). Turn on automatic snapshots.
2. **Address.** In Squarespace open Domains, the domain, DNS, and add a record: type A, host `quotes`, data the static IP. Leave the other records alone.
3. **Install.** In the server's browser terminal:

   ```
   curl -fsSL https://get.docker.com | sudo sh
   ssh-keygen -t ed25519 -N "" -f ~/.ssh/id_ed25519
   cat ~/.ssh/id_ed25519.pub
   ```

   Copy the line it shows. On GitHub open the repository, Settings, Deploy keys, Add deploy key, paste it, and leave write access off. Then:

   ```
   git clone git@github.com:mariomassoud/quotations-invoices-tsm.git app
   cd app
   bash live.sh setup
   ```

4. **Move the data.** On your computer, make a backup and send it to the server (the key file comes from Lightsail, Account, SSH keys):

   ```
   docker compose exec db pg_dump -U quotations -Fc -f /tmp/backup.dump quotations
   docker compose cp db:/tmp/backup.dump quotations-backup.dump
   scp -i KEY.pem quotations-backup.dump ubuntu@STATIC-IP:
   ```

   On the server: `bash live.sh restore ~/quotations-backup.dump`
5. **People.** On the server: `bash live.sh user`

Later, to bring new changes online: `git push` on your computer, then `bash live.sh update` on the server. `bash live.sh` lists the other commands. Daily copies of the database are in the `backups` folder on the server; keep a copy somewhere else too.
