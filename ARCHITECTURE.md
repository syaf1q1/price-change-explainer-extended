# Architecture

![Architecture and data flow](docs/architecture.png)

(Source of the diagram: [docs/architecture.html](docs/architecture.html); `node docs/make-images.mjs` redraws the PNG.)

One Nuxt 4 project does everything: the pages in `app/` (built ahead of time as a single-page app) and the back end
in `server/` (Nitro server routes). The same code runs in both layouts below.

## Two layouts

| | Installed system (users) | Server (operators, developers) |
| --- | --- | --- |
| Started by | `installer/launcher.mjs` from the Start-menu shortcut, with the bundled Node.js runtime | `docker compose up` (Node 24 image) or `npm run build && npm start`; `npm run dev` for development |
| Address | `http://127.0.0.1:3456` or the next free port, local only; the launcher opens the browser | `http://<host>:3000` behind an HTTPS reverse proxy |
| `APP_MODE` | `desktop` (set by the launcher) | `server` |
| Settings read from | environment variables first, then `%APPDATA%\PriceChangeExplainerExtended\settings.json`, written by the first-run pop-up | environment variables (`.env` with Docker Compose or the shell) |
| Data folder | `%APPDATA%\PriceChangeExplainerExtended` (`app.db`, `backups\`, `logs\`) | `DATA_DIR` (`/data` volume in Docker, `./.data` from source) |
| Legacy files | the two folders chosen in the pop-up, or `sample_data\` next to the program | `LEGACY_EXPORTS_DIR`, `LEGACY_COMPANY_DIR` (mounted read-only in Docker), or `USE_SAMPLE_DATA=true` |
| First administrator | pop-up, from `127.0.0.1` only, until set-up is complete | `/setup` page with `SETUP_TOKEN` |

One settings loader for both: [server/utils/config.ts](server/utils/config.ts). The setting names are those in
`.env.example`.

## What comes from the legacy system and what is new

**Read only, never changed** (the system never connects to the SAP database; it reads exported files):

| File | Gives | Read by |
| --- | --- | --- |
| `SE16_MARA.txt` | items and products | `server/legacy/sap.ts` |
| `SE16_LFA1.txt` | suppliers (vendor number, name) | `server/legacy/sap.ts` |
| `SE16_TCURR.txt` | exchange rates (inverted dates) | `server/legacy/sap.ts` |
| `SAP_EXPORT_BOM.csv` | product BOMs | `server/legacy/sap.ts` |
| `SAP_EXPORT_COSTED_BOM.csv` | SAP's cost today, to reproduce | `server/legacy/sap.ts` |
| `SAP_EXPORT_PRICE_CONDITIONS.csv` | supplier prices SAP costs with | `server/legacy/sap.ts` |
| `price_lists/PriceList_*.xlsx` | full-precision prices, 2026 remarks, 2027 quotes | `server/legacy/pricelists.ts` |
| `Old Product Bom/OldBOM_FY2025_*.xlsx` | last year's BOM | `server/legacy/oldbom.ts` |

The import job ([server/legacy/import.ts](server/legacy/import.ts), run at start-up when the database is empty and from
Administration, **Import again**) checks each file (type, 10 MB limit, no macros, formulas never evaluated), loads it into
its own tables and records every problem in `import_issues` (page **Data issues**), with file, sheet and row.

**New:** the system's own SQLite database (`app.db`): accounts, sessions, submissions, the audit log, the outbox and AI
calls ([server/database/migrations.ts](server/database/migrations.ts)).

## How SAP stays in step

The system never writes to SAP. Approved prices go out as a file, and come back through the next export:

1. The item manager approves a submission. It takes effect in this system on its effective date.
2. **Export new approved prices for SAP** (approval queue) writes a CSV of approved, not yet exported prices (material, vendor, price, currency,
   per, valid from, reason, submission number) and stamps each submission with the export time
   ([server/api/manager/sap-export.post.ts](server/api/manager/sap-export.post.ts)).
3. The item manager enters the prices in SAP (purchasing info record / condition records).
4. The next SAP export is re-imported. SAP's cost then includes the new price, and the import flags any item where
   SAP and the approved price still disagree.

## The path of one submission

| Step | What happens | File |
| --- | --- | --- |
| 1 | Supplier signs in; session cookie set | `app/pages/login.vue`, `server/api/auth/login.post.ts`, `server/utils/auth.ts` |
| 2 | The form lists only this supplier's items, with the latest price | `app/pages/supplier/index.vue`, `server/api/supplier/items.get.ts` |
| 3 | Submit: checked in the page, then on the server with zod; the vendor comes from the account, never from the request | `server/api/supplier/submissions.post.ts`, `server/utils/schemas.ts` |
| 4 | Saved as **pending** with the previous price, % change, flags (>30%, currency/unit change, vague or instruction-like reason) and an audit record; the item manager gets a message | `server/utils/workflow.ts`, `server/utils/reasons.ts`, `server/utils/audit.ts` |
| 5 | Item manager approves or rejects (reason required for a rejection); the supplier is told | `app/pages/manager/index.vue`, `server/api/manager/submissions/[id]/decision.post.ts` |
| 6 | Export for SAP (above) | `app/pages/manager/index.vue`, `server/api/manager/sap-export.post.ts` |
| 7 | Procurement opens a product: SAP's cost reproduced, then re-costed with approved prices effective on the chosen date, compared with last year's BOM | `app/pages/products/[id].vue`, `server/api/products/[id].get.ts`, `server/utils/costing.ts`, `server/utils/compare.ts` |
| 8 | **Explain**: the AI groups the reasons into themes; the program checks the answer and adds the money per theme | `server/api/products/[id]/explain.post.ts`, `server/utils/explain.ts`, `server/utils/llm.ts` |

## The AI call

- **Where:** only on the server, in [server/utils/llm.ts](server/utils/llm.ts). The browser never calls OpenAI and never
  gets the key.
- **What is sent:** for each changed item: item number, description, old and new cost, contribution, and its reasons
  (id, source type, date, supplier name, the supplier's words, theme suggested by the program, quality). No vendor
  numbers, e-mails, user names, file paths or the rest of the price lists. Prompt: [prompts/explain-v1.md](prompts/explain-v1.md)
  (version `explain-ext-v1.2`).
- **What comes back:** JSON with a headline, themes (each a list of reason ids), cautions and one sentence per item.
- **How it is checked** ([server/utils/explain.ts](server/utils/explain.ts)): every reason id must exist, belong to that
  item and be usable (not vague, empty or flagged); every number in the text must be in the data; every quoted phrase
  must be the supplier's own words; anything else is removed or replaced and listed under "checks". The money per theme
  and all totals are calculated in code. If the answer is late (25 s, 1 retry), invalid, over the cap or the key is
  missing or rejected, the program's own answer is shown with the same numbers.
- **Logged:** each call in `ai_calls` and `logs/run_log.jsonl` (input, output, tokens, time, cost, never the key).

## Endpoints and who may call them

Every route checks the session and role with `requireUser(event, roles)`. Every POST also needs the same origin and the
`x-requested-with: pcx` header.

| Endpoint | Roles |
| --- | --- |
| `GET /api/health` | anyone |
| `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` | anyone |
| `POST /api/auth/password` | signed in |
| `GET /api/notifications`, `POST /api/notifications/read` | signed in (own messages only) |
| `GET /api/supplier/items`, `GET/POST /api/supplier/submissions`, `POST /api/supplier/submissions/:id/withdraw` | supplier (own vendor only) |
| `GET /api/manager/submissions` | item manager, admin |
| `POST /api/manager/submissions/:id/decision`, `POST /api/manager/sap-export` | item manager |
| `GET /api/manager/prices`, `GET /api/issues` | item manager, procurement, admin |
| `GET /api/products`, `GET /api/products/:id`, `POST /api/products/:id/explain` | procurement, item manager, admin |
| `GET /api/audit` | admin, item manager |
| `GET/POST /api/admin/users`, `PATCH /api/admin/users/:id`, `GET /api/admin/system`, `POST /api/admin/import`, `POST /api/admin/backup`, `POST /api/admin/settings` | admin (`settings` only in the installed system) |
| `GET /api/setup/status` | anyone (says only whether set-up is needed) |
| `POST /api/setup/test-key`, `check-folders`, `browse`, `complete` | before set-up only: from `127.0.0.1` (installed) or with `SETUP_TOKEN` (server); afterwards admin only, and `complete` never again |

## Protection points

| Point | How |
| --- | --- |
| The AI key | In `.env` / environment (server) or `settings.json` in `%APPDATA%` (installed). Only `llm.ts` reads it. The page only ever gets it masked (last four characters) |
| Supplier text and the AI | Treated as data: instruction-like text is flagged and not used as a reason; the prompt tells the model that reasons are quoted data; the output checks remove anything not in the data; numbers are calculated in code |
| Supplier data separation | The vendor is taken from the signed-in account, never from the request; tested by calling the API directly as another supplier |
| Sessions | Random token, only its hash stored; cookie `httpOnly`, `SameSite=Strict`, `Secure` with HTTPS; 8 hours |
| Requests | zod validation, 64 KB limit, rate limits, CSP and other headers ([server/middleware/00.request.ts](server/middleware/00.request.ts), [server/plugins/csp.ts](server/plugins/csp.ts)) |
| Audit | Append-only table (triggers) with a hash chain checked on **Administration** |
| Legacy system | Files are opened read-only; nothing connects to the SAP database |
