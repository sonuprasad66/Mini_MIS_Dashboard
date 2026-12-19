// At most ONE exception per record. Priority: duplicate > amount_mismatch > needs_review > unmatched.
const { toRupees } = require('./parse');
const { bankAmt } = require('./reconcile/tally_bank');
const { docTypeOf, isPartyVoucher } = require('./reconcile/sap_tally');

const rs = (p) => toRupees(Math.abs(p)).toFixed(2).replace(/\.00$/, '');

function buildExceptions(rec) {
  const { vouchers, bank, matches, st, tb } = rec;
  const out = new Map(); // "source:id" -> exception, first writer wins (higher priority first)
  const put = (source, id, type, note) => { const k = source + ':' + id; if (!out.has(k)) out.set(k, { source, record_id: id, exception_type: type, note }); };

  for (const [later, earlier] of st.duplicates) {
    const v = vouchers.find((x) => x.voucher_no === later);
    put('tally', later, 'duplicate', `Same ${v.voucher_type === 'Receipt' ? 'receipt' : 'payment'} entered twice (see ${earlier})`);
  }
  for (const [vno, m] of tb.mismatches) {
    const v = vouchers.find((x) => x.voucher_no === vno);
    const vAmt = m.groupTotal || v.debit_paise || v.credit_paise, bAmt = bankAmt(m.bank);
    const note = v.voucher_type === 'Receipt' && bAmt < vAmt
      ? `Bank credit is Rs ${rs(vAmt - bAmt)} less than the ${m.groupTotal ? 'vouchers combined' : 'voucher'}: customer's bank deducted charges`
      : `Voucher says ${toRupees(vAmt)}, bank ${v.voucher_type === 'Receipt' ? 'received' : 'paid'} ${toRupees(bAmt)}`;
    put('tally', vno, 'amount_mismatch', note);
  }
  for (const [vno, note] of [...st.review, ...tb.bankReview]) put('tally', vno, 'needs_review', note);

  const bankLinked = new Set(matches.filter((m) => m.right_source === 'bank' && m.match_type !== 'review').map((m) => m.right_id));
  const sapLinked = new Set(matches.filter((m) => m.left_source === 'sap' && m.match_type !== 'review').map((m) => m.right_id));
  for (const v of vouchers) {
    if (out.has('tally:' + v.voucher_no)) continue;
    const hasBank = matches.some((m) => m.left_id === v.voucher_no && m.right_source === 'bank');
    const partyId = isPartyVoucher(v) ? st.partyOf(v.party_ledger, docTypeOf(v)) : null;
    if (partyId && !sapLinked.has(v.voucher_no)) put('tally', v.voucher_no, 'unmatched', 'No SAP invoice found for this voucher');
    else if (!hasBank) put('tally', v.voucher_no, 'unmatched', 'No bank line found for this voucher');
  }
  for (const b of bank) {
    if (bankLinked.has(b.txn_id) || out.has('bank:' + b.txn_id)) continue;
    if (matches.some((m) => m.right_id === b.txn_id && m.match_type === 'review')) continue; // already flagged on the voucher
    put('bank', b.txn_id, 'unmatched', /CHGS|CHARGES/i.test(b.description) ? 'Bank charge not booked in Tally' : 'Bank line has no entry in Tally');
  }
  return [...out.values()].sort((a, b) => a.source.localeCompare(b.source) || a.record_id.localeCompare(b.record_id));
}
module.exports = { buildExceptions };
