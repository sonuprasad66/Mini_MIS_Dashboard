// Compares our output folder with the July answer key (links, exceptions, MIS) the way the brief describes.
const fs = require('fs');
const path = require('path');
const { parse } = require('csv-parse/sync');
const [out, keyDir, month = '2026-07'] = process.argv.slice(2);
const csv = (f) => parse(fs.readFileSync(f, 'utf8'), { columns: true, skip_empty_lines: true });
const dir = (f) => path.join(f);

const sets = (rows, f) => new Set(rows.map(f));
function f1(ours, key) {
  const tp = [...ours].filter((x) => key.has(x)).length;
  const p = ours.size ? tp / ours.size : 0, r = key.size ? tp / key.size : 0;
  return { p, r, f1: p + r ? (2 * p * r) / (p + r) : 0, missing: [...key].filter((x) => !ours.has(x)), extra: [...ours].filter((x) => !key.has(x)) };
}
const pair = (r) => [`${r.left_source}:${r.left_id}`, `${r.right_source}:${r.right_id}`].sort().join(' | ');

const keyM = csv(dir(keyDir + '/matches.csv'));
const ourM = csv(dir(out + '/matches.csv')).filter((r) => r.match_type !== 'review');
// Only links belonging to the key month: voucher (or bank line) dated in that month. Dates come from the DB.
const Database = require('better-sqlite3');
const db = new Database(path.join(out, 'mis.db'), { readonly: true });
const vdate = Object.fromEntries(db.prepare('SELECT voucher_no,date FROM vouchers').all().map((r) => [r.voucher_no, r.date]));
const bdate = Object.fromEntries(db.prepare('SELECT txn_id,txn_date FROM bank_lines').all().map((r) => [r.txn_id, r.txn_date]));
const inMonth = (r) => {
  const t = r.left_source === 'tally' ? r.left_id : r.right_id;
  if (r.right_source === 'bank') return vdate[t].startsWith(month) || bdate[r.right_id].startsWith(month);
  return vdate[t].startsWith(month);
};
const links = f1(sets(ourM.filter(inMonth), pair), sets(keyM, pair));

const keyE = csv(dir(keyDir + '/exceptions.csv')), ourE = csv(dir(out + '/exceptions.csv'));
const eKey = (r) => `${r.source}:${r.record_id}:${r.exception_type}`;
const monthOfRec = (r) => (r.source === 'tally' ? vdate[r.record_id] : r.source === 'bank' ? bdate[r.record_id] : db.prepare('SELECT posting_date d FROM invoices WHERE doc_no=?').get(r.record_id)?.d) || '';
const exc = f1(sets(ourE.filter((r) => monthOfRec(r).startsWith(month)), eKey), sets(keyE, eKey));

const keyMis = JSON.parse(fs.readFileSync(keyDir + '/mis_summary.json'))[month];
const ourMis = JSON.parse(fs.readFileSync(out + '/mis_summary.json'))[month];
let ok = 0, tot = 0; const bad = [];
for (const k of Object.keys(keyMis)) {
  tot++;
  const good = k === 'top_5_vendors' ? JSON.stringify(ourMis[k].map((v) => v.vendor)) === JSON.stringify(keyMis[k].map((v) => v.vendor)) &&
      ourMis[k].every((v, i) => Math.abs(v.net_amount - keyMis[k][i].net_amount) <= 1)
    : Math.abs(ourMis[k] - keyMis[k]) <= 1;
  if (good) ok++; else bad.push(`${k}: ours ${JSON.stringify(ourMis[k])} key ${JSON.stringify(keyMis[k])}`);
}
const pct = (x) => (x * 100).toFixed(1) + '%';
console.log(`LINKS      P ${pct(links.p)}  R ${pct(links.r)}  F1 ${pct(links.f1)}  (missing ${links.missing.length}, extra ${links.extra.length})`);
console.log(`EXCEPTIONS P ${pct(exc.p)}  R ${pct(exc.r)}  F1 ${pct(exc.f1)}  (missing ${exc.missing.length}, extra ${exc.extra.length})`);
console.log(`MIS        ${ok}/${tot} figures within Rs 1`);
console.log(`SCORE      ${(links.f1 * 40 + exc.f1 * 20 + (ok / tot) * 30).toFixed(1)} / 90 (excl. 10 for running first time)`);
if (process.env.VERBOSE) {
  console.log('\nMissing links:', links.missing.slice(0, 40)); console.log('Extra links:', links.extra.slice(0, 40));
  console.log('Missing exceptions:', exc.missing); console.log('Extra exceptions:', exc.extra.slice(0, 40)); console.log('MIS diffs:', bad);
}
