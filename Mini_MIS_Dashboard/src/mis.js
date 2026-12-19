// Monthly MIS figures. One small function per figure. Money stays in paise until the very end.
const cfg = require('./config');
const { toRupees } = require('./parse');
const { tdsPaise } = require('./reconcile/helpers');

const monthEnd = (m) => { const [y, mo] = m.split('-').map(Number); return `${m}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, '0')}`; };
const sum = (rows, f) => rows.reduce((a, r) => a + f(r), 0);

const revenue = (inv, m) => sum(inv.filter((i) => i.doc_type === 'Sales' && i.posting_date.startsWith(m)), (i) => i.net_paise);
const expenses = (inv, m) => sum(inv.filter((i) => i.doc_type === 'Purchase' && i.posting_date.startsWith(m)), (i) => i.net_paise);
const netCashFlow = (bank, m) => sum(bank.filter((b) => b.txn_date.startsWith(m)), (b) => b.credit_paise - b.debit_paise);
const closingBalance = (bank, m) => { const l = bank.filter((b) => b.txn_date.startsWith(m)); return l.length ? l[l.length - 1].balance_paise : 0; };

// An invoice is settled by month end when cash from vouchers dated by then + TDS covers the gross.
function outstanding(rec, docType, m) {
  const end = monthEnd(m), { st } = rec;
  let total = 0;
  for (const i of rec.invoices) {
    if (i.doc_type !== docType || i.posting_date > end) continue;
    const al = st.allocs.filter((a) => a.inv.doc_no === i.doc_no && a.voucher.date <= end);
    const cash = sum(al, (a) => a.cash);
    const bp = (al.find((a) => a.bp !== null) || {}).bp ?? [...(st.learned.get(i.party_id) || [0])][0];
    if (cash + tdsPaise(i.net_paise, bp) < i.gross_paise - cfg.TDS_TOLERANCE_PAISE) total += i.gross_paise;
  }
  return total;
}

function topVendors(inv, m) {
  const by = new Map();
  for (const i of inv.filter((x) => x.doc_type === 'Purchase' && x.posting_date.startsWith(m))) by.set(i.party_name, (by.get(i.party_name) || 0) + i.net_paise);
  return [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5).map(([vendor, p]) => ({ vendor, net_amount: toRupees(p) }));
}

function unreconciled(rec, m) {
  const linked = new Set(rec.matches.filter((x) => x.right_source === 'bank' && x.match_type !== 'review').map((x) => x.right_id));
  const lines = rec.bank.filter((b) => b.txn_date.startsWith(m) && !linked.has(b.txn_id));
  return { count: lines.length, amount: sum(lines, (b) => b.debit_paise + b.credit_paise) };
}

function computeMis(rec) {
  const months = [...new Set(rec.bank.map((b) => b.txn_date.slice(0, 7)))].sort();
  const result = {};
  for (const m of months) {
    const u = unreconciled(rec, m);
    result[m] = {
      revenue: toRupees(revenue(rec.invoices, m)), expenses: toRupees(expenses(rec.invoices, m)),
      net_cash_flow: toRupees(netCashFlow(rec.bank, m)), closing_bank_balance: toRupees(closingBalance(rec.bank, m)),
      receivables_outstanding: toRupees(outstanding(rec, 'Sales', m)), payables_outstanding: toRupees(outstanding(rec, 'Purchase', m)),
      top_5_vendors: topVendors(rec.invoices, m), unreconciled_count: u.count, unreconciled_amount: toRupees(u.amount),
    };
  }
  return result;
}
module.exports = { computeMis };
