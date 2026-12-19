// Runs all passes over every record in the DB and returns links plus what the exceptions step needs.
const { Links } = require('./helpers');
const { reconcileSapTally } = require('./sap_tally');
const { reconcileTallyBank } = require('./tally_bank');

function reconcile(db) {
  const invoices = db.prepare('SELECT * FROM invoices ORDER BY posting_date, doc_no').all();
  const vouchers = db.prepare('SELECT * FROM vouchers ORDER BY date, voucher_no').all();
  const bank = db.prepare('SELECT * FROM bank_lines ORDER BY seq').all();
  const links = new Links();
  const st = reconcileSapTally(invoices, vouchers, links);
  const tb = reconcileTallyBank(vouchers, bank, links, st);

  // match_id per group (one group per voucher), numbered in stable order.
  const order = vouchers.filter((v) => links.list.some((l) => l.group === v.voucher_no)).map((v) => v.voucher_no);
  const ids = new Map(order.map((g, i) => [g, 'M' + String(i + 1).padStart(5, '0')]));
  const rows = links.list.map((l) => ({
    match_id: ids.get(l.group), left_source: l.left.s, left_id: l.left.id, right_source: l.right.s, right_id: l.right.id,
    match_type: l.type, confidence: l.confidence, reason: l.reason,
  })).sort((a, b) => a.match_id.localeCompare(b.match_id) || a.left_source.localeCompare(b.left_source) ||
    a.left_id.localeCompare(b.left_id) || a.right_id.localeCompare(b.right_id));
  return { invoices, vouchers, bank, matches: rows, st, tb };
}
module.exports = { reconcile };
