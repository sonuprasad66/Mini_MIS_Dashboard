// Reads the three CSVs (and opening balances) into SQLite. Upserts, so running twice is safe.
const fs = require('fs');
const path = require('path');
const Database = require('better-sqlite3');
const { parse } = require('csv-parse/sync');
const { parseDate, parseAmountToPaise } = require('./parse');

function openDb(file) {
  const db = new Database(file);
  db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
  return db;
}

function readCsv(file) {
  const text = fs.readFileSync(file, 'utf8').replace(/^﻿/, '');
  const rows = parse(text, { columns: (h) => h.map((x) => x.trim()), skip_empty_lines: true, relax_column_count: true });
  return rows.map((r) => { for (const k of Object.keys(r)) r[k] = (r[k] || '').trim(); return r; });
}

// Generic loader: parse each row, skip (and count) rows that fail.
function load(db, rows, rawTable, idCol, upsertSql, toParams, name, log) {
  const rawStmt = db.prepare(`INSERT INTO ${rawTable}(id,row_json) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET row_json=excluded.row_json`);
  const stmt = db.prepare(upsertSql);
  let ok = 0; const bad = [];
  db.transaction(() => {
    rows.forEach((r, i) => {
      try {
        const id = r[idCol];
        if (!id) throw new Error('missing ID');
        const params = toParams(r, i);
        rawStmt.run(id, JSON.stringify(r));
        stmt.run(...params);
        ok++;
      } catch (e) { bad.push(`row ${i + 2}: ${e.message}`); }
    });
  })();
  log(`  ${name}: ${ok} rows loaded` + (bad.length ? `, ${bad.length} skipped (e.g. ${bad.slice(0, 3).join('; ')})` : ''));
}

const UPSERT = (table, cols, key) =>
  `INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')}) ` +
  `ON CONFLICT(${key}) DO UPDATE SET ${cols.filter((c) => c !== key).map((c) => `${c}=excluded.${c}`).join(',')}`;

function ingest(db, inputDir, log = console.log) {
  const get = (f) => path.join(inputDir, f);
  load(db, readCsv(get('sap_invoices.csv')), 'raw_sap', 'Document No',
    UPSERT('invoices', ['doc_no', 'posting_date', 'doc_type', 'party_id', 'party_name', 'reference', 'net_paise', 'gst_paise', 'gross_paise', 'due_date'], 'doc_no'),
    (r) => [r['Document No'], parseDate(r['Posting Date']), r['Document Type'], r['Customer/Vendor ID'], r['Customer/Vendor Name'],
      r['Reference'], parseAmountToPaise(r['Net Amount']), parseAmountToPaise(r['GST Amount']), parseAmountToPaise(r['Gross Amount']),
      r['Due Date'] ? parseDate(r['Due Date']) : null], 'invoices', log);
  load(db, readCsv(get('tally_vouchers.csv')), 'raw_tally', 'Voucher No',
    UPSERT('vouchers', ['voucher_no', 'date', 'voucher_type', 'party_ledger', 'narration', 'debit_paise', 'credit_paise'], 'voucher_no'),
    (r) => [r['Voucher No'], parseDate(r['Date']), r['Voucher Type'], r['Party Ledger'], r['Narration'],
      parseAmountToPaise(r['Debit']), parseAmountToPaise(r['Credit'])], 'vouchers', log);
  load(db, readCsv(get('bank_statement.csv')), 'raw_bank', 'Txn ID',
    UPSERT('bank_lines', ['txn_id', 'txn_date', 'value_date', 'description', 'ref_no', 'debit_paise', 'credit_paise', 'balance_paise', 'seq'], 'txn_id'),
    (r, i) => [r['Txn ID'], parseDate(r['Txn Date']), r['Value Date'] ? parseDate(r['Value Date']) : null, r['Description'], r['Ref / Cheque No'],
      parseAmountToPaise(r['Debit']), parseAmountToPaise(r['Credit']), parseAmountToPaise(r['Balance']), i], 'bank_lines', log);

  const ob = get('opening_balances.json');
  if (fs.existsSync(ob)) {
    const v = JSON.parse(fs.readFileSync(ob, 'utf8'));
    db.prepare(UPSERT('meta', ['key', 'value'], 'key')).run('opening_balances', JSON.stringify(v));
  }
}
module.exports = { openDb, ingest };
