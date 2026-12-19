// Runs the steps in order: ingest -> reconcile -> exceptions -> MIS -> outputs -> (optional) serve.
const fs = require('fs');
const path = require('path');
const { openDb, ingest } = require('./ingest');
const { reconcile } = require('./reconcile');
const { buildExceptions } = require('./exceptions');
const { computeMis } = require('./mis');
const { saveResults, writeOutputs } = require('./output');

const REQUIRED = ['sap_invoices.csv', 'tally_vouchers.csv', 'bank_statement.csv'];

function run(opts) {
  const input = path.resolve(opts.input), output = path.resolve(opts.output);
  for (const f of REQUIRED) if (!fs.existsSync(path.join(input, f))) throw new Error(`Missing input file: ${path.join(input, f)}`);
  fs.mkdirSync(output, { recursive: true });
  const dbFile = path.resolve(opts.db || path.join(output, 'mis.db'));
  if (opts.reset && fs.existsSync(dbFile)) fs.unlinkSync(dbFile);

  console.log('[1/5] Ingest');
  const db = openDb(dbFile);
  ingest(db, input);
  console.log('[2/5] Reconcile');
  const rec = reconcile(db);
  console.log(`      ${rec.matches.length} links`);
  console.log('[3/5] Exceptions');
  const exceptions = buildExceptions(rec);
  console.log(`      ${exceptions.length} exceptions`);
  console.log('[4/5] MIS');
  const mis = computeMis(rec);
  saveResults(db, rec.matches, exceptions, mis);
  console.log('[5/5] Write outputs');
  writeOutputs(db, output);
  console.log(`Done. Files in ${output}`);
  return { db, dbFile };
}
module.exports = { run };
