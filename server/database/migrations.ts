// Schema migrations (PR-3). Each migration runs once, in order, inside a transaction, and is recorded in
// schema_migrations. Never edit a migration that has shipped: add a new one.
//
// Money: every price and cost is stored as TEXT holding an exact decimal ('2.6400', '8.57547') with its
// currency in a separate column. Arithmetic is done with decimal.js (server/utils/money.ts), never floats.
// Dates: effective dates are calendar dates 'YYYY-MM-DD' in Malaysia time (Asia/Kuala_Lumpur, UTC+8).
// A price takes effect at 00:00 Malaysia time on its effective date. Timestamps are UTC ISO-8601.

export interface Migration { id: number, name: string, sql: string }

export const MIGRATIONS: Migration[] = [
  {
    id: 1,
    name: 'legacy import tables',
    sql: `
CREATE TABLE import_runs (
  id INTEGER PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running','ok','failed')),
  exports_dir TEXT, company_dir TEXT, sample INTEGER NOT NULL DEFAULT 0,
  costing_date TEXT,
  counts TEXT, message TEXT, triggered_by INTEGER
);
CREATE TABLE materials (
  matnr TEXT PRIMARY KEY, description TEXT NOT NULL, type TEXT, mat_group TEXT, uom TEXT,
  src_file TEXT, src_sheet TEXT, src_row INTEGER
);
CREATE TABLE vendors (
  lifnr TEXT PRIMARY KEY, name TEXT NOT NULL, country TEXT, city TEXT, currency TEXT,
  src_file TEXT, src_sheet TEXT, src_row INTEGER
);
CREATE TABLE fx_rates (
  currency TEXT NOT NULL, valid_from TEXT NOT NULL, rate TEXT NOT NULL,
  src_file TEXT, src_sheet TEXT, src_row INTEGER,
  PRIMARY KEY (currency, valid_from)
);
CREATE TABLE products (
  product TEXT PRIMARY KEY, description TEXT NOT NULL, costing_date TEXT, sap_total TEXT,
  total_src_row INTEGER
);
CREATE TABLE costed_lines (
  product TEXT NOT NULL, item_no TEXT NOT NULL, component TEXT NOT NULL, description TEXT,
  qty TEXT NOT NULL, uom TEXT, unit_cost TEXT NOT NULL, value TEXT NOT NULL, currency TEXT,
  src_file TEXT, src_sheet TEXT, src_row INTEGER,
  PRIMARY KEY (product, item_no, component)
);
CREATE TABLE price_conditions (
  id INTEGER PRIMARY KEY, vendor TEXT NOT NULL, vendor_name TEXT, material TEXT NOT NULL,
  price TEXT NOT NULL, currency TEXT NOT NULL, per INTEGER NOT NULL, uom TEXT,
  valid_from TEXT NOT NULL, valid_to TEXT NOT NULL,
  src_file TEXT, src_sheet TEXT, src_row INTEGER
);
CREATE INDEX ix_cond_material ON price_conditions(material);
CREATE TABLE price_list_entries (
  id INTEGER PRIMARY KEY, material TEXT NOT NULL, vendor TEXT, supplier_raw TEXT NOT NULL, supplier_name TEXT NOT NULL,
  currency TEXT, price TEXT, per INTEGER NOT NULL DEFAULT 1, effective TEXT, remark TEXT, previous_price TEXT,
  pending INTEGER NOT NULL DEFAULT 0, notes TEXT,
  src_file TEXT NOT NULL, src_sheet TEXT NOT NULL, src_row INTEGER NOT NULL
);
CREATE INDEX ix_ple_material ON price_list_entries(material);
CREATE TABLE old_boms (
  product TEXT PRIMARY KEY, description TEXT, costing_date TEXT, total_material TEXT, fx TEXT, src_file TEXT
);
CREATE TABLE old_bom_lines (
  product TEXT NOT NULL, part_no TEXT NOT NULL, item_no TEXT, description TEXT, qty TEXT NOT NULL, uom TEXT,
  unit_cost TEXT NOT NULL, ext_cost TEXT NOT NULL, src_file TEXT, src_sheet TEXT, src_row INTEGER,
  PRIMARY KEY (product, part_no)
);
CREATE TABLE old_bom_suppliers (
  product TEXT NOT NULL, part_no TEXT NOT NULL, supplier_name TEXT NOT NULL, vendor TEXT, currency TEXT NOT NULL,
  price TEXT NOT NULL, per INTEGER NOT NULL, myr_per_unit TEXT NOT NULL,
  src_file TEXT, src_sheet TEXT, src_row INTEGER
);
CREATE TABLE import_issues (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL, severity TEXT NOT NULL, message TEXT NOT NULL,
  src_file TEXT, src_sheet TEXT, src_row INTEGER, material TEXT, product TEXT, vendor TEXT
);
`,
  },
  {
    id: 2,
    name: 'accounts, sessions, submissions, audit',
    sql: `
CREATE TABLE users (
  id INTEGER PRIMARY KEY,
  email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('supplier','item_manager','procurement','admin')),
  vendor TEXT,                       -- SAP vendor number, suppliers only
  password_hash TEXT NOT NULL,
  disabled INTEGER NOT NULL DEFAULT 0,
  failed_logins INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT,
  must_change_password INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL, created_by INTEGER, last_login_at TEXT,
  CHECK ((role = 'supplier') = (vendor IS NOT NULL))
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL, expires_at TEXT NOT NULL
);
CREATE TABLE submissions (
  id INTEGER PRIMARY KEY,
  vendor TEXT NOT NULL, material TEXT NOT NULL,
  price TEXT NOT NULL, currency TEXT NOT NULL, per INTEGER NOT NULL CHECK (per IN (1,100,1000)),
  effective_date TEXT NOT NULL,
  reason_code TEXT NOT NULL, reason TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','withdrawn')),
  previous_price TEXT, previous_currency TEXT, previous_per INTEGER, previous_source TEXT,
  change_pct TEXT, flagged INTEGER NOT NULL DEFAULT 0, flag_note TEXT,
  reason_check TEXT,                 -- JSON: quality/theme/note from the program's reason check
  submitted_by INTEGER NOT NULL REFERENCES users(id), submitted_at TEXT NOT NULL,
  decided_by INTEGER REFERENCES users(id), decided_at TEXT, decision_note TEXT,
  sap_exported_at TEXT, sap_export_file TEXT,
  idempotency_key TEXT NOT NULL UNIQUE
);
CREATE INDEX ix_sub_status ON submissions(status);
CREATE INDEX ix_sub_vendor ON submissions(vendor);
-- one open submission per supplier, item and date (double submissions, PR-8)
CREATE UNIQUE INDEX ux_sub_pending ON submissions(vendor, material, effective_date) WHERE status = 'pending';

CREATE TABLE audit_log (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  actor_id INTEGER, actor_role TEXT,
  action TEXT NOT NULL, entity TEXT, entity_id TEXT,
  old_value TEXT, new_value TEXT, reason TEXT,
  request_id TEXT,
  prev_hash TEXT NOT NULL, hash TEXT NOT NULL
);
-- The application cannot change or remove audit records (PR-4).
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_log BEGIN SELECT RAISE(ABORT, 'audit_log is append-only'); END;

CREATE TABLE outbox (
  id INTEGER PRIMARY KEY, created_at TEXT NOT NULL, to_user INTEGER REFERENCES users(id),
  subject TEXT NOT NULL, body TEXT NOT NULL, read_at TEXT
);
CREATE TABLE ai_calls (
  id INTEGER PRIMARY KEY, ts TEXT NOT NULL, day TEXT NOT NULL, user_id INTEGER, model TEXT, prompt_version TEXT,
  tokens_in INTEGER, tokens_out INTEGER, seconds REAL, cost_usd TEXT, ok INTEGER NOT NULL, error TEXT
);
CREATE INDEX ix_ai_day ON ai_calls(day);
`,
  },
]
