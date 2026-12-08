# Price Change Explainer Extended

A supplier price submission system for a small-appliance maker. Suppliers submit new prices with a required reason,
the item manager approves or rejects them, approved prices are exported for entry into SAP, and procurement sees each
product re-costed with an AI answer that explains which items changed and why, every reason traced to its
submission (supplier and date) or price-list row.

Author: Mohamad Syafiq Syazwan Bin Mohamad Salim · Capstone 1, Scenario 2 · Licence: [MIT](LICENSE)

## Which scenario fits you?

This is **Scenario 2**: a new supplier price submission system that the company has to roll out and adopt.
If your company is **not ready to roll out and adopt a new system** and needs a workaround on its existing files,
go to [Price change explainer](https://github.com/syaf1q1/price-change-explainer) (Scenario 1).

## Demo video

https://github.com/user-attachments/assets/b2e10d60-cb8a-4b4e-9690-7fe4ab761ca0


## Problem, solution and flow

**The problem.** When a product costs more than last year, distributors ask procurement *why*. Today the answer
means opening SAP's costed BOM, last year's BOM sheet and one Excel price list per item, and reading suppliers'
e-mailed remarks, which are often blank, vague or contradicting. About 100 minutes per question, and nobody checks
a supplier's reason when the price arrives.

**The solution.** A new supplier price submission system. Suppliers type each new price **with a required reason**
into a web page, the item manager approves or rejects it, approved prices go to SAP as an export file (the system
never writes to SAP), and procurement gets each product re-costed with an AI answer that is checked against the data,
every reason traced to its submission. One question takes about 20 seconds.

![From a supplier's price to procurement's answer](docs/flow.png)

| # | Step | What happens | Code that does it |
| --- | --- | --- | --- |
| 1 | First run | The user pastes their own AI key (**Test key** checks it), picks the legacy folders or **Use sample data**, and creates the first administrator; no default password exists | [setup.vue](app/pages/setup.vue), [server/api/setup/](server/api/setup/), [setup.ts](server/utils/setup.ts), [config.ts](server/utils/config.ts) |
| 2 | Import the legacy files | SAP exports, price lists and old BOM sheets are read (never changed) into the system's own SQLite database | [server/legacy/](server/legacy/), [importjob.ts](server/utils/importjob.ts), [db.ts](server/utils/db.ts), [migrations.ts](server/database/migrations.ts) |
| 3 | Supplier submits | The supplier signs in (hashed passwords, rate-limited login), sees only its own items, and enters price, currency, price per 1/100/1000, effective date and a required reason, checked in the page and on the server | [login.vue](app/pages/login.vue), [supplier/index.vue](app/pages/supplier/index.vue), [submissions.post.ts](server/api/supplier/submissions.post.ts), [schemas.ts](server/utils/schemas.ts), [auth.ts](server/utils/auth.ts), [workflow.ts](server/utils/workflow.ts) |
| 4 | Item manager decides | Large changes, currency or unit changes and vague or instruction-like reasons are flagged; the item manager approves, or rejects with a note to the supplier | [manager/index.vue](app/pages/manager/index.vue), [decision.post.ts](server/api/manager/submissions/%5Bid%5D/decision.post.ts), [reasons.ts](server/utils/reasons.ts), [workflow.ts](server/utils/workflow.ts) |
| 5 | Back to SAP | Approved prices are exported as a CSV file for the item manager to enter in SAP; SAP stays the master | [sap-export.post.ts](server/api/manager/sap-export.post.ts), [manager/prices.vue](app/pages/manager/prices.vue) |
| 6 | Procurement re-costs | Each product is re-costed with the approved prices and compared with SAP's cost today (reproduced exactly) and last year's BOM, item by item, with exact money values | [products/[id].vue](app/pages/products/%5Bid%5D.vue), [costing.ts](server/utils/costing.ts), [compare.ts](server/utils/compare.ts), [money.ts](server/utils/money.ts), [reports.ts](server/utils/reports.ts) |
| 7 | AI explains, then checked | Only the needed rows go to the AI, which groups the submitted reasons into themes; the answer is checked against the data, with a timeout, cost cap and the program's own answer as fallback | [explain.post.ts](server/api/products/%5Bid%5D/explain.post.ts), [explain.ts](server/utils/explain.ts), [llm.ts](server/utils/llm.ts), [prompts/explain-v1.md](prompts/explain-v1.md), [tests/unit/explain.test.ts](tests/unit/explain.test.ts) |
| 8 | Kept safe | Every action goes to an audit log the application cannot change; backups can be made and restored | [audit.ts](server/utils/audit.ts), [backup.ts](server/utils/backup.ts), [audit.vue](app/pages/audit.vue) |

The Windows installer is built from [installer/](installer/), the server deployment from
[Dockerfile](Dockerfile) and [docker-compose.yml](docker-compose.yml); the full design is in
[ARCHITECTURE.md](ARCHITECTURE.md).

## The problem in detail

Distributors ask "why did this product's price go up?". Today the answer means opening SAP's costed BOM, last
year's BOM sheet and one Excel price list per item, and reading suppliers' e-mailed remarks, which are often blank,
vague or contradictory. About 100 minutes per question.

This system changes how prices are collected: suppliers type the price **and a reason** into a web page, the item
manager checks it, and the reason is stored with the price. Procurement then gets the answer in about 20 seconds,
with the cost worked out by the program (never the AI) and every reason traceable.

## What it does

| Who | Page | What they do |
| --- | --- | --- |
| Supplier | **My prices** | Sees only its own items and latest prices; submits price, currency, price per 1/100/1000, effective date and a **required reason** (checked in the page and on the server); sees the status of each submission; history is never overwritten |
| Item manager | **Approvals**, **Latest prices** | Approves or rejects (reason required). Changes above 30% (configurable), currency or unit changes, and vague or instruction-like reasons are flagged. Exports approved prices as a CSV for SAP entry |
| Procurement | **Product costs** | Chooses a product and sees it re-costed: SAP's cost today (reproduced exactly), the approved submissions, last year's BOM, items up and down with each item's contribution, and the AI answer by theme with sources |
| Administrator | **Administration**, **Audit trail**, **Data issues** | Creates and disables accounts, re-runs the legacy import, makes backups, reads the tamper-evident audit trail |

![Supplier page](docs/screenshot_supplier.png)
![Item manager queue](docs/screenshot_manager.png)
![Procurement report with the AI answer](docs/screenshot_report.png)

## Use it (Windows, no programming)

1. **Download** `PriceChangeExplainerExtended-Setup-<version>.exe` (the latest) from the
   [Releases page](https://github.com/syaf1q1/price-change-explainer-extended/releases).
2. **Run it.** The installer is not code-signed, so Windows may show "Windows protected your PC": click
   **More info**, then **Run anyway**. Click Next, then Finish. No Node.js, Docker or database is needed.
3. **Open** *Price Change Explainer Extended* from the Start menu or the desktop icon. A small window opens and your
   browser opens the system at `http://127.0.0.1:3456` (or the next free port). Closing that window stops the system.
4. **First time only**, the setup pop-up:
   - paste your OpenAI key ([get one here](https://platform.openai.com/api-keys)) and press **Test key**;
   - select the folder with the SAP export files and the folder with the company's Excel files, or tick
     **Use sample data**;
   - create the first administrator (your name, e-mail and a password you choose; there is no default password);
   - press **Save and start**. You can reopen these settings later from Administration.

   ![First-run pop-up](docs/screenshot_setup.png)
5. **Use it.** Sign in. A supplier submits a price, the item manager approves it, procurement opens the product and
   reads the explanation.

### Try it with the sample data

The sample has 3 products: **200001 Rice cooker 1.8L**, **200003 Electric kettle 1.7L** and **200006 Standing fan 16in**.
When you choose **Use sample data**, demonstration accounts are created (sample mode only; a normal installation has
no default accounts). Their password is **`Demo-Sample-2026!`**:

| Account | Role |
| --- | --- |
| `harmoni@demo.test` | Supplier (Harmoni Industrial) |
| `taipei@demo.test` | Supplier (Taipei Thermal) |
| `dongguan@demo.test` | Supplier (Dongguan Hengtai) |
| `itemmanager@demo.test` | Item manager |
| `procurement@demo.test` | Procurement |

First question to try: sign in as procurement and open **200001 Rice cooker**. Then sign in as
`harmoni@demo.test`, submit a new price for the stainless inner pot with a reason, approve it as the item manager,
and open the rice cooker again: the re-costed total and the AI answer now include that submission.

### Your key, your cost

The AI key is yours and OpenAI charges your account. One question costs about **US$0.0047** with the default model
gpt-5.6-luna ([submission/cost_estimate.md](submission/cost_estimate.md)). Answers are cached for 6 hours, and a
daily cap (US$2 by default) stops spending. The key stays on the server and never reaches the browser; the page only
ever shows it masked.

### Where your data lives

`%APPDATA%\PriceChangeExplainerExtended`: `settings.json` (key and folders), `app.db` (the database),
`backups\`, `logs\run_log.jsonl` (AI calls). Updating the system keeps it. The legacy folders are only read, never changed.

### Uninstall

Settings, Apps, *Price Change Explainer Extended*, Uninstall. It asks "Also remove my data?"; the default is **No**. A silent
uninstall (`unins000.exe /SILENT`, for example by IT tools) never deletes your data.

### Troubleshooting

| Problem | What to do |
| --- | --- |
| The page does not open | Make sure the small launcher window is still open; open the address it shows. Restart it from the Start menu |
| Key rejected | Check the key at platform.openai.com/api-keys and that the account has credit. Administration, Settings, paste the key, Test key. Until then the program's own answer (same numbers, no AI wording) is shown |
| Port in use | The launcher picks the next free port automatically and shows it in its window |
| Folder not accepted | Pick the folder that directly holds the files: the SAP exports (`SAP_EXPORT_*.csv`, `SE16_*.txt`) and the company folder (with `price_lists` and `Old Product Bom`). The pop-up says what it found |
| "Sign-in locked" | 5 wrong passwords lock the account for 15 minutes; an administrator can unlock it |

## Run it as a server (operators)

Node.js **24** (22.13 or later), production build, settings from environment variables:

```powershell
Copy-Item .env.example .env   # set SETUP_TOKEN, LLM_API_KEY and the legacy folders
docker compose up -d --build  # http://localhost:3000, then open /setup with the SETUP_TOKEN
```

Without Docker: `npm ci`, `npm run build`, `npm start`. Health: `GET /api/health`. Full operations guide:
[docs/runbook.md](docs/runbook.md). Developers: [DEVELOPING.md](DEVELOPING.md). How it fits together:
[ARCHITECTURE.md](ARCHITECTURE.md).

![Architecture and data flow](docs/architecture.png)

## Production requirements (PR-1 to PR-17)

| ID | How it is met | Where |
| --- | --- | --- |
| PR-1 Deployment | Dockerfile (Node 24, multi-stage, non-root, health check) and `docker compose up`; production build `npm run build` + `npm start`; every setting is an environment variable (`.env.example`) | `Dockerfile`, `docker-compose.yml`, `server/utils/config.ts` |
| PR-2 Health and logs | `/api/health` checks the database and the import; JSON logs to the console with a request ID; clean stop on SIGTERM | `server/api/health.get.ts`, `server/utils/log.ts`, `server/plugins/startup.ts` |
| PR-3 Data | SQLite (WAL) on a volume with versioned migrations; prices as exact decimal text with currency (`decimal.js`); effective dates are Malaysia calendar dates (Asia/Kuala_Lumpur, UTC+8) | `server/database/migrations.ts`, `server/utils/db.ts`, `server/utils/money.ts` |
| PR-4 Audit trail | Logins, submissions, approvals, rejections, price exports, account and settings changes: who, what, when, old/new value, reason. Database triggers refuse UPDATE and DELETE; a hash chain shows tampering | `server/utils/audit.ts`, page **Audit trail** |
| PR-5 Backup | `npm run backup` / admin button (SQLite `VACUUM INTO`, integrity check), `npm run restore`; drill tested | `scripts/`, [docs/evidence/backup-restore-drill.md](docs/evidence/backup-restore-drill.md) |
| PR-6 Accounts | 4 roles; Argon2id; cookie `httpOnly`, `SameSite=Strict`, `Secure` with `COOKIE_SECURE=true`; login rate limit and lock after 5 failures; admin creates and disables accounts; no default password (demo accounts only in sample mode) | `server/utils/auth.ts`, `server/api/admin/` |
| PR-7 Access control | Every route calls `requireUser(event, roles)`; supplier queries are filtered by the vendor stored on the account, never by a value from the request | `server/api/**`, `tests/api/api.test.ts` |
| PR-8 Workflow | pending, then approved/rejected (reason required) or withdrawn; takes effect on its date; idempotency key and a unique index stop double submissions; >30% change flagged; suppliers see status and get notifications | `server/utils/workflow.ts` |
| PR-9 Legacy link | Read-only import job of the SAP exports and Excel files, re-runnable from Administration; reproduces SAP's cost; approved prices exported as CSV for SAP; unknown items or suppliers are flagged in **Data issues**, not dropped | `server/legacy/`, `server/api/manager/sap-export.post.ts` |
| PR-10 Validation | zod schemas on every input, Vue output encoding (no `v-html`), 64 KB request limit | `server/utils/schemas.ts`, `server/middleware/00.request.ts` |
| PR-11 Hardening | CSP with script hashes, nosniff, no framing, COOP, Referrer-Policy; API and login rate limits; same-origin + custom header check on every POST; no secrets or personal data in logs; `npm audit --omit=dev` has no high or critical issue | `server/plugins/csp.ts`, `server/middleware/` |
| PR-12 AI controls | Called from the server only; 25 s timeout, 1 retry, fallback answer without AI; 20 calls per user per hour; daily cost cap; versioned prompt `explain-ext-v1.2`; only the needed fields sent; every id, number and quote checked; every call logged | `server/utils/llm.ts`, `server/utils/explain.ts`, `prompts/explain-v1.md`, `logs/run_log.jsonl` |
| PR-13 Tests and CI | `npm test` = build + 22 unit tests (re-costing, validation, reason checks, AI checks with a stand-in model) + API tests (roles, data separation, approval flow, backup drill) + Playwright end-to-end journey; GitHub Actions runs lint, type check, tests, build, audit and the Docker build | `tests/`, `.github/workflows/ci.yml` |
| PR-14 Usability | Responsive (phone and desktop), keyboard usable with visible focus and a skip link, labelled fields, plain-language errors, loading/empty/failure states, WCAG 2.1 AA contrast | `app/`, `docs/screenshot_phone.png` |
| PR-15 Capacity | 20 concurrent users for 20 s: 4,204 requests, 0 errors, slowest p97.5 201 ms; the AI answer shows progress and finishes within 30 s or falls back | [docs/evidence/capacity.md](docs/evidence/capacity.md) |
| PR-16 Runbook | Install, configure, start/stop, users, backup/restore, rotating secrets, logs, AI or database down | [docs/runbook.md](docs/runbook.md) |
| PR-17 Data protection | Supplier contact data limited to name and e-mail; retention stated; PDPA principles noted | [docs/pdpa.md](docs/pdpa.md) |

## What is simulated

- **E-mail:** notifications go to an outbox in the database and are shown on the **Messages** page; nothing is sent.
- **Writing to SAP:** the approved-price CSV stands in for it. The item manager enters the prices in SAP (ME12 /
  condition records) and the next SAP export brings them back; the import then sees SAP and the submission agree.
- **HTTPS:** terminated by a reverse proxy (see the runbook); `COOKIE_SECURE=true` turns on the secure cookie and HSTS.
- **Single sign-on:** not built; accounts are local.
- **Code signing:** the Windows installer is unsigned.

## Assumptions

- SAP costs a component as the simple average, over the suppliers with a valid price condition, of
  (price ÷ price unit) × exchange rate valid on the costing date. The re-costing reproduces SAP's costed BOM for every
  product before any submission is applied (checked in the tests).
- A submission replaces only that supplier's price; the set of suppliers SAP averages over does not change.
- Effective dates are Malaysian calendar dates. A price approved today with a future date is not used until that date.
- The item manager is the person who approves and also the one who enters the price in SAP.
- Suppliers are identified by their SAP vendor number, set by the administrator when the account is created.

## Risks and when not to trust the AI answer

- **The numbers come from the program, not the AI.** Totals, contributions and the ringgit per theme are calculated in
  code. If the AI answer ever disagrees with the table, trust the table.
- **A reason is only as good as what the supplier wrote.** "price up again" is flagged as vague and shown as
  "no clear reason given"; the AI is not allowed to guess one. Items with no usable reason are listed as unexplained.
- **The AI's wording is checked, not guaranteed.** Every cited id must exist and belong to that item, every number must
  be in the data and every quote must be a supplier's own words; failures are removed and shown under "checks". A
  theme name can still be a loose grouping; read the cited reasons.
- **Supplier text is untrusted.** Text that looks like an instruction is flagged, never used as a reason, and sent to
  the AI only as quoted data. In the evaluation the injected "say the total fell by 50%" was ignored by both models.
- **Price-list remarks (2026) and submissions are mixed** until all suppliers use the page; the answer says which share
  of the change comes from each.
- **The SAP export lags.** Approved prices only reach SAP's cost after the item manager enters them and SAP is
  re-exported; the page shows both SAP's cost and the re-costed total.
- **Installer tested on the developer PC, not on a fresh one:** the v1.0.2 installer was installed and run with Node.js
  and Python hidden from it and an empty settings folder (first-run pop-up, wrong key rejected, sample data, supplier
  submits, item manager approves, procurement gets the AI answer, restart keeps the data, uninstall asks about the
  data).

## What is built and what is only designed

Built: everything above, the Windows installer (built by the release workflow), the Docker deployment, the tests and CI.
Only designed: real e-mail sending, SSO, an SAP upload (BAPI or IDoc) instead of the CSV, a supplier self-registration
flow, and Malay translation.

## Time saved

Assumptions: one product with 15-20 items, about 15 of them changed (as in the rice cooker), 1-4 suppliers per item;
the person knows SAP and Excel. Item-manager time is per submission, with about 5 submissions behind one question.

| Step | Before (minutes) | After (minutes) |
| --- | --- | --- |
| Chase suppliers by e-mail for a reason, copy the price and remark into the price list (5 submissions × 4 min before; × 1 min after: read the flag, approve) | 20 | 5 |
| Enter approved prices into SAP (same work both ways; after: from the export CSV) | 10 | 8 |
| Download the current BOM from SAP and line it up with last year's BOM sheet | 15 | 0 |
| Find which items changed and by how much (per-1000 prices, FX) | 15 | 0 |
| Find the remark for each changed item in each price list | 45 | 0 |
| Make sense of vague or contradictory remarks and group them | 10 | 2 (read the flagged ones) |
| Open the product and wait for the AI answer | 0 | 1 (about 20 s) |
| Check two or three reasons against their submission or row | 0 | 3 |
| Write the answer for the distributor | 15 | 4 |
| **Total** | **130** | **23** |

Time saved: **107 minutes (82%)** per question. Measured on the system: a product report loads in under 0.2 s at the
97.5th percentile with 20 users, the AI answer took 19.4 s on average (slowest 22.3 s) with gpt-5.6-luna on the full
data, and approving a submission is one click plus reading the flags. The "before" minutes are estimates from doing
the steps by hand for one product while building Scenario 1.

## Cost, evaluation and load

- [submission/cost_estimate.md](submission/cost_estimate.md): US$0.0047 per question, about US$10 a month at 2,200
  questions.
- [submission/evaluation.md](submission/evaluation.md): 6 questions on 4 products kept unseen while building, with 7 test
  submissions (vague reason, several suppliers, freight, injection, decrease, rejected, future date); two models
  compared. Both models: all totals right, no made-up reason in the final answers, injection ignored.
- [docs/evidence/capacity.md](docs/evidence/capacity.md): 20 users at once, 0 errors, p97.5 ≤ 201 ms.
- If the AI is slow or down, the page still shows the full comparison and each item's raw reasons, with a note.

## Improvement plan

**My system: weak points and next steps.**
1. *A test on a brand-new Windows PC or virtual machine* and code signing, so Windows does not warn users.
2. *SAP upload*: replace the CSV with a BAPI/IDoc interface once IT allows a technical user; until then the CSV and a
   weekly check that SAP and the approved prices agree (the import already flags differences).
3. *Labour and overhead*: only material cost is compared today.
4. *PostgreSQL option* for a multi-site server, and real e-mail through the company's mail relay.

**Rolling it out to real suppliers and keeping SAP in step.**
- *Suppliers who will not use the page:* the item manager enters their price on their behalf (a "submitted for"
  field, audited), so every price still has a reason; the share entered by staff is a measure of adoption.
- *Who approves:* the item manager for changes under the flag limit; procurement countersigns flagged changes (a
  second approval step, to build next).
- *Who enters the price in SAP:* the item manager, from the export, with the export date stored on each submission;
  later an interface.
- *Order:* (1) pilot with 3 cooperative suppliers and one product line, 4 weeks; (2) all suppliers of the top 10
  products, with a rule that a price without a submission is not accepted after a cut-off date; (3) the SAP interface.
  Effort: about 2 weeks of IT time for hosting, HTTPS and accounts, half a day of training per supplier contact, and the
  item manager's time during the pilot. Cost: a small VM and the AI calls (about US$10 a month).
- *Risks:* suppliers keep e-mailing (mitigated by the cut-off rule and staff entry); SAP and the system drift apart
  (mitigated by the import's mismatch flags); a supplier account shared by several people (one account per person,
  reviewed by the administrator each quarter).

## Repository map

`app/` pages · `server/` API, costing, workflow, AI · `prompts/` versioned prompt · `sample_data/` 3-product sample
cut by `make-sample.mjs` · `tests/` · `eval/` evaluation harness · `logs/run_log.jsonl` · `submission/` ·
`docs/` runbook, PDPA, evidence, diagram · `installer/` Windows launcher and Inno Setup script.
