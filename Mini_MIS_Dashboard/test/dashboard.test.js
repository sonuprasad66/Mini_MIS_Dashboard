// The dashboard API must return exactly the numbers in mis_summary.json.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { run } = require('../src/pipeline');
const { start } = require('../src/server');

const DATA = process.env.MIS_DATA || path.join(__dirname, '..', '..', 'Zenalyst_MIS_Assignment_Data');
const get = (port, url) => new Promise((res, rej) => http.get({ port, path: url }, (r) => { let b = ''; r.on('data', (c) => (b += c)); r.on('end', () => res(JSON.parse(b))); }).on('error', rej));

test('API equals mis_summary.json and a second run changes nothing', { skip: !fs.existsSync(DATA) && 'data folder not available' }, async () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'mis-'));
  const { db, dbFile } = run({ input: DATA, output: out });
  const count = () => db.prepare('SELECT (SELECT count(*) FROM invoices)+(SELECT count(*) FROM vouchers)+(SELECT count(*) FROM bank_lines) c').get().c;
  const before = count(), files1 = fs.readFileSync(path.join(out, 'matches.csv'), 'utf8');
  run({ input: DATA, output: out });
  assert.equal(count(), before);
  assert.equal(fs.readFileSync(path.join(out, 'matches.csv'), 'utf8'), files1);
  db.close();
  start(dbFile, 3951);
  const mis = JSON.parse(fs.readFileSync(path.join(out, 'mis_summary.json'), 'utf8'));
  for (const m of Object.keys(mis)) assert.deepEqual(await get(3951, '/api/mis?month=' + m), { month: m, ...mis[m] });
  process.exit(0);
});
