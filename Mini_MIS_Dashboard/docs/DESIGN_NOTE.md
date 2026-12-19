# Design note

**Database.** SQLite, one file. `raw_sap/raw_tally/raw_bank` keep each CSV row as loaded (audit trail). Clean tables:
`invoices(doc_no PK)`, `vouchers(voucher_no PK)`, `bank_lines(txn_id PK, seq)` with money as integer paise and ISO dates.
Result tables `matches`, `exceptions`, `mis_monthly` are rebuilt each run. Ingestion is idempotent: `INSERT ... ON CONFLICT DO UPDATE`
on the source ID, so re-running or adding a month never duplicates. `seq` keeps statement order, because the closing balance is the last line.

**Indexes** (schema.sql): `idx_inv_date` (monthly revenue/expenses), `idx_inv_party` (party + type candidate lookup), `idx_inv_ref` (reference match),
`idx_vch_date`, `idx_bank_date(txn_date, seq)` (month filters, last line of month), `idx_bank_amt` (amount lookups), `idx_match_l/r` (find links from either side).

**50 clients x 10 lakh transactions a month (= 5 crore rows a month).**
* Add `client_id` to every table, primary key and index; every query filters by it. Per-client auth and access.
* Move to Postgres. Partition `bank_lines`, `vouchers`, `invoices` by month (and hash by client); keep recent partitions hot.
* Bulk load with `COPY` instead of row-by-row upserts, into a staging table, then merge.
* Matching today scans candidates per voucher. At scale use blocking: candidates only from the same client, party, amount bucket and date window,
  using the indexes above, so work is proportional to candidates, not to all pairs. Subset-sum passes stay capped (2-4 items).
* Run reconciliation as background jobs per client per month (queue + workers), incremental: only new or changed records and the still-open
  items are reprocessed, not the full history.
* Precompute monthly aggregates (the `mis_monthly` idea) and refresh them per job; the dashboard reads only aggregates.
* Keep an audit trail of every link (rule, confidence, run id, who overrode it) and monitor job time, match rate and exception rate per client.
* LLM use: only to help write or refine rules/party aliases offline, never per row, so results stay repeatable and cheap.
