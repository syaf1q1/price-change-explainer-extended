# Data protection (PR-17)

Malaysia's Personal Data Protection Act 2010 (PDPA, as amended in 2024) applies to the personal data this system
keeps about the people who sign in: supplier contact persons and company staff. Supplier companies, items and prices
are business data, not personal data. This note says what is kept, why, for how long, and how each PDPA principle is
met. It is not legal advice; the company's data protection officer should review it before go-live.

## What personal data is kept

| Data | Where | Why it is needed | Kept for |
| --- | --- | --- | --- |
| Name and work e-mail of each user | `users` | Sign-in, showing who submitted or approved a price | While the account exists; a disabled account is kept so the audit trail still names who acted |
| Password | `users` (Argon2id hash only) | Sign-in | Replaced when changed |
| Role, SAP vendor number (suppliers) | `users` | Access control | As above |
| Failed sign-ins, lock time, last sign-in | `users` | Account lockout (PR-6) | Overwritten on each sign-in |
| Session | `sessions` (hash of the token only) | Staying signed in | 8 hours; expired sessions are deleted every hour |
| Who submitted, approved or changed what | `submissions`, `audit_log` (user id and role) | Traceability of price changes (PR-4) | Kept with the price records (see below) |
| Messages to a user | `outbox` | Simulated e-mail notifications | Deleted 180 days after being read |

**Not collected:** phone numbers, addresses, IC numbers, photos, IP addresses (rate limiting uses the address in memory
only, for at most one hour), browser fingerprints, or tracking cookies. The only cookie is the session cookie.

**Supplier contact details are limited** to one name and one work e-mail per account. The form does not ask for
anything else, and a supplier sees only its own account and prices.

## Retention

- Price submissions and the audit trail are business records of how costs were set. They are kept for **7 years**
  (the period Malaysian law requires for accounting records), then deleted by the administrator from a backup-verified
  copy. The system itself never deletes them (the audit log is append-only).
- Backups: the newest 14 are kept in the data folder; off-site copies follow the company's backup policy.
- AI run log (`logs/run_log.jsonl`): holds item descriptions, supplier company names, prices and the suppliers'
  reasons; no personal data. Kept 12 months for cost and quality checks.
- Server logs: no e-mail addresses, names, passwords, tokens or supplier text (redacted in `server/utils/log.ts`); kept
  as long as the host's log rotation (suggested 30 days).

## PDPA principles

| Principle | How the system meets it |
| --- | --- |
| General (lawful purpose, only what is needed) | Data is used only to run the price submission process; minimal fields (above) |
| Notice and choice | The sign-in page says what is kept and why; the supplier agreement or account invitation should repeat it (text to be added by the company) |
| Disclosure | Not shared with third parties. The AI service receives item, price and reason data and supplier company names, never names or e-mails of people |
| Security | Hashed passwords, locked-out accounts, roles checked on every request, HTTPS with secure cookies, security headers, rate limits, append-only audit trail, backups (see ARCHITECTURE.md) |
| Retention | Periods stated above; sessions and read messages are deleted automatically |
| Data integrity | Users correct their own name and e-mail through the administrator; the audit trail records the change |
| Access | A user can ask the administrator for their data; the administrator can list the account, its submissions and its audit entries |
| Breach notification (2024 amendment) | If personal data may have leaked: contain (disable accounts, rotate the key, see runbook section 7), tell the data protection officer, who notifies the Commissioner and, where needed, the people affected |
| Data processors | The hosting provider and OpenAI are processors; OpenAI receives no personal data from this system. Use the API (not consumer) terms, which do not train on API data by default |

## Designed, not built

- A button to anonymise a closed account (replace name and e-mail with "former user #id") after the retention period.
- An export of one user's data for an access request (today the administrator collects it from the Administration and
  Audit pages).
