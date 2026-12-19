// Tally voucher <-> bank line passes.
const cfg = require('../config');
const { extractRefs, nameInText } = require('../parse');
const { daysBetween, cashOf } = require('./helpers');
const { isPartyVoucher } = require('./sap_tally');

const bankAmt = (b) => b.debit_paise || b.credit_paise;
// Receipt <-> bank credit, Payment <-> bank debit.
const rightDirection = (v, b) => (v.voucher_type === 'Receipt' ? b.credit_paise > 0 : b.debit_paise > 0);
// Text after the bank/code prefix, e.g. "RTGS CR-KARB0626117-KANCHI EDUCATIONAL SOC INV-2113" -> name + refs.
const descName = (d) => d.split('-').slice(2).join(' ') || d;
const chequeNo = (s) => (/(?:chq|cheque)(?: no)?\.? *(\d{5,7})/i.exec(s) || /CHQ PAID-(\d+)/i.exec(s) || [])[1];

// Non-party ledgers (rent, GST, salary, loan, TDS, PF) have no SAP party; their bank text carries a keyword instead.
const KEYWORDS = [[/rent/i, /RENT/], [/loan|emi/i, /LOAN|ECS/], [/gst/i, /GST/], [/salar/i, /SAL/], [/tds/i, /TAX PMT|CBDT/], [/\bpf\b|\besi\b/i, /EPFO/]];

// Is there evidence (beyond amount) that this bank line belongs to this voucher?
function evidence(v, b) {
  const cq = chequeNo(v.narration);
  if (cq && chequeNo(b.description) === cq) return 'cheque';
  if (nameInText(v.party_ledger, descName(b.description)) >= cfg.NAME_THRESHOLD) return 'party';
  const vr = extractRefs(v.narration), br = extractRefs(b.description);
  if (vr.some((r) => br.includes(r))) return 'ref';
  if (KEYWORDS.some(([l, k]) => l.test(v.party_ledger + ' ' + v.narration) && k.test(b.description))) return 'keyword';
  return null;
}
function inWindow(v, b, ev) {
  const d = daysBetween(v.date, b.txn_date);
  return d >= -cfg.BANK_DAYS_BEFORE && d <= (ev === 'cheque' ? cfg.CHEQUE_DAYS_AFTER : cfg.BANK_DAYS_AFTER);
}
const addLink = (links, v, b, type, conf, reason) =>
  links.add(v.voucher_no, { s: 'tally', id: v.voucher_no }, { s: 'bank', id: b.txn_id }, type, conf, reason);

// PASS 4: same amount, right direction, date window, and party/reference/cheque agrees.
function passBankExact(vouchers, bank, used, links, skip, review) {
  const done = new Set();
  for (const v of vouchers) {
    if (skip.has(v.voucher_no) || v.voucher_type === 'Journal') continue;
    const cands = bank.filter((b) => !used.has(b.txn_id) && bankAmt(b) === cashOf(v) && rightDirection(v, b))
      .map((b) => ({ b, ev: evidence(v, b) })).filter((c) => c.ev && inWindow(v, c.b, c.ev));
    if (!cands.length) continue;
    cands.sort((x, y) => Math.abs(daysBetween(v.date, x.b.txn_date)) - Math.abs(daysBetween(v.date, y.b.txn_date)));
    const tie = cands.length > 1 && Math.abs(daysBetween(v.date, cands[0].b.txn_date)) === Math.abs(daysBetween(v.date, cands[1].b.txn_date));
    if (tie) {
      review.set(v.voucher_no, `Could match bank lines ${cands.map((c) => c.b.txn_id).join(', ')}`);
      for (const c of cands) addLink(links, v, c.b, 'review', 0.4, 'Several bank lines fit equally (amount, party, date)');
      done.add(v.voucher_no);
      continue;
    }
    used.add(cands[0].b.txn_id);
    addLink(links, v, cands[0].b, 'exact', 1.0, 'Same amount, party and date window');
    done.add(v.voucher_no);
  }
  return done;
}

// PASS 5: one bank line pays several vouchers of the same party (sum of 2..4 vouchers = bank amount,
// or a few rupees less when the sender's bank deducted charges).
function passBankGroup(vouchers, bank, used, links, skip, mismatches) {
  const open = vouchers.filter((v) => !skip.has(v.voucher_no) && isPartyVoucher(v));
  for (const b of bank.filter((x) => !used.has(x.txn_id))) {
    const cands = open.filter((v) => !skip.has(v.voucher_no) && rightDirection(v, b) &&
      nameInText(v.party_ledger, descName(b.description)) >= cfg.NAME_THRESHOLD && inWindow(v, b, 'party'));
    const found = findSubsets(cands, bankAmt(b));
    const exact = found.filter((f) => f.diff === 0);
    const pool = exact.length ? exact : found;
    if (pool.length !== 1) continue;
    used.add(b.txn_id);
    for (const v of pool[0].vouchers) {
      addLink(links, v, b, 'fuzzy', 0.8, 'One bank line for several vouchers');
      skip.add(v.voucher_no);
      if (pool[0].diff) mismatches.set(v.voucher_no, { bank: b, diff: pool[0].diff, groupTotal: pool[0].vouchers.reduce((a, x) => a + cashOf(x), 0) });
    }
  }
}
function findSubsets(cands, target) {
  const out = [];
  const walk = (start, chosen, sum) => {
    const diff = sum - target;
    if (chosen.length >= 2 && Math.abs(diff) <= cfg.GROUP_DIFF_MAX_PAISE) out.push({ vouchers: chosen.slice(), diff });
    if (chosen.length === 4) return;
    for (let i = start; i < cands.length; i++) { chosen.push(cands[i]); walk(i + 1, chosen, sum + cashOf(cands[i])); chosen.pop(); }
  };
  walk(0, [], 0);
  return out;
}

// PASS 6: a Journal books bank charges (one journal -> many bank lines) or an interest credit.
function passJournal(vouchers, bank, used, links, skip) {
  for (const v of vouchers.filter((x) => x.voucher_type === 'Journal')) {
    const month = v.date.slice(0, 7);
    if (v.debit_paise) { // money in: interest
      const b = bank.find((x) => !used.has(x.txn_id) && x.credit_paise === v.debit_paise && x.txn_date.startsWith(month) && /INT/i.test(x.description));
      if (b) { used.add(b.txn_id); addLink(links, v, b, 'exact', 1.0, 'Journal books this interest credit'); skip.add(v.voucher_no); }
      continue;
    }
    const lines = bank.filter((x) => !used.has(x.txn_id) && x.debit_paise > 0 && x.txn_date.startsWith(month) && /CHGS|CHARGES/i.test(x.description));
    const total = (ls) => ls.reduce((a, x) => a + x.debit_paise, 0);
    // Regular lines (RTGS/SMS charges) are always in the journal. Odd ones (returned cheque, cheque book)
    // may be booked elsewhere, so find the one combination of odd lines that makes the total match.
    const regular = lines.filter((x) => /RTGS CHGS|SMS ALERT/i.test(x.description));
    const odd = lines.filter((x) => !regular.includes(x)).slice(0, 8);
    const fits = [];
    for (let mask = 0; mask < 1 << odd.length; mask++) {
      const chosen = regular.concat(odd.filter((_, i) => mask & (1 << i)));
      if (total(chosen) === v.credit_paise) fits.push(chosen);
    }
    const pick = fits.length === 1 ? fits[0] : null;
    if (!pick) continue;
    for (const b of pick) { used.add(b.txn_id); addLink(links, v, b, 'fuzzy', 0.8, 'Monthly journal books this bank charge'); }
    skip.add(v.voucher_no);
  }
}

// PASS 7: same party, same direction, date window, amount differs a little (bank deducted charges / typo).
function passBankLoose(vouchers, bank, used, links, skip, mismatches) {
  const free = (v) => !skip.has(v.voucher_no) && isPartyVoucher(v);
  const near = (v) => bank.filter((b) => !used.has(b.txn_id) && rightDirection(v, b) && inWindow(v, b, 'party') &&
    Math.abs(bankAmt(b) - cashOf(v)) <= cfg.BANK_DIFF_MAX_PAISE && nameInText(v.party_ledger, descName(b.description)) >= cfg.NAME_THRESHOLD);
  for (const v of vouchers.filter(free)) {
    const c = near(v);
    if (c.length !== 1) continue;
    const rivals = vouchers.filter((o) => free(o) && o !== v && near(o).some((b) => b === c[0]));
    if (rivals.length) continue; // two vouchers want the same bank line: do not guess
    used.add(c[0].txn_id);
    addLink(links, v, c[0], 'fuzzy', 0.8, 'Same transaction, amounts differ (see exceptions)');
    if (bankAmt(c[0]) !== cashOf(v)) mismatches.set(v.voucher_no, { bank: c[0], diff: bankAmt(c[0]) - cashOf(v) });
    skip.add(v.voucher_no);
  }
}

function reconcileTallyBank(vouchers, bank, links, st) {
  const used = new Set(), skip = new Set(st.duplicates.keys()), review = new Map(), mismatches = new Map();
  for (const v of passBankExact(vouchers, bank, used, links, skip, review)) skip.add(v);
  passBankGroup(vouchers, bank, used, links, skip, mismatches);
  passBankLoose(vouchers, bank, used, links, skip, mismatches);
  passJournal(vouchers, bank, used, links, skip);
  return { usedBank: used, bankReview: review, mismatches };
}
module.exports = { reconcileTallyBank, bankAmt };
