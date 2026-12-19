-- Raw rows exactly as loaded (audit trail). Primary key = source ID so re-runs upsert.
CREATE TABLE IF NOT EXISTS raw_sap   (id TEXT PRIMARY KEY, row_json TEXT);
CREATE TABLE IF NOT EXISTS raw_tally (id TEXT PRIMARY KEY, row_json TEXT);
CREATE TABLE IF NOT EXISTS raw_bank  (id TEXT PRIMARY KEY, row_json TEXT);

CREATE TABLE IF NOT EXISTS invoices (
  doc_no TEXT PRIMARY KEY, posting_date TEXT, doc_type TEXT, party_id TEXT, party_name TEXT,
  reference TEXT, net_paise INTEGER, gst_paise INTEGER, gross_paise INTEGER, due_date TEXT);
CREATE TABLE IF NOT EXISTS vouchers (
  voucher_no TEXT PRIMARY KEY, date TEXT, voucher_type TEXT, party_ledger TEXT, narration TEXT,
  debit_paise INTEGER, credit_paise INTEGER);
CREATE TABLE IF NOT EXISTS bank_lines (
  txn_id TEXT PRIMARY KEY, txn_date TEXT, value_date TEXT, description TEXT, ref_no TEXT,
  debit_paise INTEGER, credit_paise INTEGER, balance_paise INTEGER, seq INTEGER);

-- Results (recomputed on every run).
CREATE TABLE IF NOT EXISTS matches (
  match_id TEXT, left_source TEXT, left_id TEXT, right_source TEXT, right_id TEXT,
  match_type TEXT, confidence REAL, reason TEXT, PRIMARY KEY (left_source, left_id, right_source, right_id));
CREATE TABLE IF NOT EXISTS exceptions (
  source TEXT, record_id TEXT, exception_type TEXT, note TEXT, PRIMARY KEY (source, record_id));
CREATE TABLE IF NOT EXISTS mis_monthly (month TEXT PRIMARY KEY, json TEXT);
CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);

-- Why each index exists:
CREATE INDEX IF NOT EXISTS idx_inv_date  ON invoices(posting_date);            -- monthly revenue/expenses
CREATE INDEX IF NOT EXISTS idx_inv_party ON invoices(party_id, doc_type);      -- candidate lookup by party
CREATE INDEX IF NOT EXISTS idx_inv_ref   ON invoices(reference);               -- reference matching
CREATE INDEX IF NOT EXISTS idx_vch_date  ON vouchers(date);                    -- month filters
CREATE INDEX IF NOT EXISTS idx_bank_date ON bank_lines(txn_date, seq);         -- month filters, last line of month
CREATE INDEX IF NOT EXISTS idx_bank_amt  ON bank_lines(debit_paise, credit_paise); -- amount lookups
CREATE INDEX IF NOT EXISTS idx_match_l   ON matches(left_source, left_id);     -- lookups from either side
CREATE INDEX IF NOT EXISTS idx_match_r   ON matches(right_source, right_id);
