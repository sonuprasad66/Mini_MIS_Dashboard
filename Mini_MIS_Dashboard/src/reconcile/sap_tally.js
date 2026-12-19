// SAP invoice <-> Tally voucher passes. Each pass only looks at what earlier passes left over.
const cfg = require('../config');
const { extractRefs } = require('../parse');
const { daysBetween, cashOf, tdsPaise, fitRate, makePartyFinder } = require('./helpers');

const docTypeOf = (v) => (v.voucher_type === 'Receipt' ? 'Sales' : 'Purchase');
const isPartyVoucher = (v) => v.voucher_type === 'Receipt' || v.voucher_type === 'Payment';

// State shared by the passes: what each invoice has received so far.
function makeState(invoices, vouchers) {
  return {
    invoices,
    byRef: new Map(invoices.map((i) => [i.reference, i])),
    partyOf: makePartyFinder(invoices),
    allocs: [],            // {inv, voucher, cash, bp}  cash allocated to an invoice
    paid: new Map(),       // doc_no -> cash so far
    learned: new Map(),    // party_id -> Set of TDS rates (bp) proven by exact matches
    linkedVouchers: new Set(),
    review: new Map(),     // voucher_no -> note (ambiguous candidates)
    duplicates: new Map(), // later voucher_no -> earlier voucher_no
  };
}

// Duplicate = same type, ledger, amount, narration within a few days. The LATER copy is the duplicate.
function findDuplicates(vouchers, st) {
  const seen = new Map();
  for (const v of vouchers) {
    if (!isPartyVoucher(v)) continue;
    const key = `${v.voucher_type}|${v.party_ledger}|${cashOf(v)}|${v.narration}`;
    const prev = (seen.get(key) || []).find((p) => daysBetween(p.date, v.date) <= cfg.DUPLICATE_DAYS);
    if (prev) st.duplicates.set(v.voucher_no, prev.voucher_no);
    else (seen.get(key) || seen.set(key, []).get(key)).push(v);
  }
}

function allowedRates(st, partyId) {
  const l = st.learned.get(partyId);
  return l && l.size ? [...l] : cfg.TDS_RATES_BP;
}
function learn(st, inv, bp) {
  if (!st.learned.has(inv.party_id)) st.learned.set(inv.party_id, new Set());
  st.learned.get(inv.party_id).add(bp);
}
function allocate(st, inv, voucher, cash, bp) {
  st.allocs.push({ inv, voucher, cash, bp });
  st.paid.set(inv.doc_no, (st.paid.get(inv.doc_no) || 0) + cash);
}
function isSettled(st, inv) {
  const bp = (st.learned.get(inv.party_id) && [...st.learned.get(inv.party_id)][0]) || 0;
  return (st.paid.get(inv.doc_no) || 0) + tdsPaise(inv.net_paise, bp) >= inv.gross_paise - cfg.TDS_TOLERANCE_PAISE;
}
function linkAll(st, links, v, invs, bp, type, conf, reason) {
  for (const i of invs) {
    links.add(v.voucher_no, { s: 'sap', id: i.doc_no }, { s: 'tally', id: v.voucher_no }, type, conf, reason);
    const cash = invs.length === 1 ? cashOf(v) : i.gross_paise - tdsPaise(i.net_paise, bp);
    allocate(st, i, v, cash, bp);
    if (type === 'exact' && bp !== null && !/part/i.test(reason)) learn(st, i, bp);
  }
  st.linkedVouchers.add(v.voucher_no);
}

// PASS 1: voucher narration names an invoice reference that exists in SAP, party agrees, amount fits gross - TDS.
function passReference(st, vouchers, links) {
  for (const v of vouchers) {
    if (st.linkedVouchers.has(v.voucher_no) || st.duplicates.has(v.voucher_no) || !isPartyVoucher(v)) continue;
    const refs = extractRefs(v.narration);
    const invs = refs.map((r) => st.byRef.get(r)).filter(Boolean);
    if (!refs.length || invs.length !== refs.length) continue;
    const t = docTypeOf(v);
    if (invs.some((i) => i.doc_type !== t || st.partyOf(v.party_ledger, t) !== i.party_id || i.posting_date > v.date)) continue;
    const refText = refs.join(', ');
    if (/part/i.test(v.narration) && invs.length === 1) {
      if (cashOf(v) < invs[0].gross_paise) linkAll(st, links, v, invs, null, 'exact', 1.0, `Reference ${refText} in narration; part payment`);
      continue;
    }
    let bp = fitRate(cashOf(v), invs, allowedRates(st, invs[0].party_id)) ?? fitRate(cashOf(v), invs, cfg.TDS_RATES_BP);
    // A typo in the voucher amount (e.g. 105686.66 vs 105668.66) still links when reference and party agree.
    if (bp === null) bp = fitRate(cashOf(v), invs, allowedRates(st, invs[0].party_id), cfg.REF_AMOUNT_TOLERANCE_PAISE);
    if (bp !== null) linkAll(st, links, v, invs, bp, 'exact', 1.0, `Reference ${refText} in narration`);
  }
}

// All subsets (size 1..max) of the candidate invoices whose gross - TDS equals the cash.
function fittingSubsets(cash, cands, rates, max) {
  const out = [];
  const walk = (start, chosen) => {
    if (chosen.length) { const bp = fitRate(cash, chosen, rates); if (bp !== null) out.push({ invs: chosen.slice(), bp }); }
    if (chosen.length === max) return;
    for (let i = start; i < cands.length; i++) { chosen.push(cands[i]); walk(i + 1, chosen); chosen.pop(); }
  };
  walk(0, []);
  return out;
}

// PASS 2: no (usable) reference. Same party, right direction, amount fits gross - TDS, invoice not after voucher.
function passPartyAmount(st, vouchers, links) {
  for (const v of vouchers) {
    if (st.linkedVouchers.has(v.voucher_no) || st.duplicates.has(v.voucher_no) || !isPartyVoucher(v)) continue;
    const t = docTypeOf(v), pid = st.partyOf(v.party_ledger, t);
    if (!pid) continue;
    const cands = st.invoices.filter((i) => i.party_id === pid && i.doc_type === t && i.posting_date <= v.date && !st.paid.has(i.doc_no));
    const rates = allowedRates(st, pid);
    let fits = [];
    const maxSize = Math.max(cfg.MAX_INVOICES_PER_VOUCHER, extractRefs(v.narration).length);
    for (let size = 1; size <= maxSize && !fits.length; size++)
      fits = fittingSubsets(cashOf(v), cands, rates, size).filter((f) => f.invs.length === size);
    if (fits.length === 1) linkAll(st, links, v, fits[0].invs, fits[0].bp, 'fuzzy', 0.85, 'Party, amount (net of TDS) and date');
    else if (fits.length > 1) {
      // Two or more equally good answers: never guess.
      const ids = fits.map((f) => f.invs.map((i) => i.doc_no).join('+')).join(' or ');
      st.review.set(v.voucher_no, `Could match several invoices: ${ids}`);
      for (const f of fits) for (const i of f.invs)
        links.add(v.voucher_no, { s: 'sap', id: i.doc_no }, { s: 'tally', id: v.voucher_no }, 'review', 0.4, 'Several invoices fit equally (party, amount, date)');
      st.linkedVouchers.add(v.voucher_no);
    }
  }
}

// PASS 3: a "part payment" voucher with no reference that exactly completes an invoice already part paid.
function passPartial(st, vouchers, links) {
  for (const v of vouchers) {
    if (st.linkedVouchers.has(v.voucher_no) || st.duplicates.has(v.voucher_no) || !isPartyVoucher(v) || !/part/i.test(v.narration)) continue;
    const t = docTypeOf(v), pid = st.partyOf(v.party_ledger, t);
    if (!pid) continue;
    const cands = st.invoices.filter((i) => {
      if (i.party_id !== pid || i.doc_type !== t || !st.paid.has(i.doc_no) || isSettled(st, i)) return false;
      const bp = [...(st.learned.get(pid) || [200])][0];
      const remaining = i.gross_paise - tdsPaise(i.net_paise, bp) - st.paid.get(i.doc_no);
      return Math.abs(remaining - cashOf(v)) <= cfg.PART_TOLERANCE_PAISE;
    });
    if (cands.length === 1) linkAll(st, links, v, cands, [...(st.learned.get(pid) || [200])][0], 'fuzzy', 0.8, 'Completes part payment of invoice');
  }
}

// PASS 3b: two "part payment" vouchers of the same party with no reference whose sum settles exactly one invoice.
function passPartPair(st, vouchers, links) {
  const open = vouchers.filter((v) => !st.linkedVouchers.has(v.voucher_no) && !st.duplicates.has(v.voucher_no) &&
    isPartyVoucher(v) && /part/i.test(v.narration) && st.partyOf(v.party_ledger, docTypeOf(v)));
  for (let a = 0; a < open.length; a++) for (let b = a + 1; b < open.length; b++) {
    const v1 = open[a], v2 = open[b], t = docTypeOf(v1);
    if (st.linkedVouchers.has(v1.voucher_no) || st.linkedVouchers.has(v2.voucher_no) || v1.voucher_type !== v2.voucher_type) continue;
    const pid = st.partyOf(v1.party_ledger, t);
    if (pid !== st.partyOf(v2.party_ledger, t)) continue;
    const cash = cashOf(v1) + cashOf(v2);
    const cands = st.invoices.filter((i) => i.party_id === pid && i.doc_type === t && !st.paid.has(i.doc_no) &&
      i.posting_date <= v1.date && fitRate(cash, [i], allowedRates(st, pid), cfg.PART_TOLERANCE_PAISE) !== null);
    if (cands.length !== 1) continue;
    const bp = fitRate(cash, cands, allowedRates(st, pid), cfg.PART_TOLERANCE_PAISE);
    for (const v of [v1, v2]) {
      links.add(v.voucher_no, { s: 'sap', id: cands[0].doc_no }, { s: 'tally', id: v.voucher_no }, 'fuzzy', 0.8, 'Two part payments add up to the invoice');
      allocate(st, cands[0], v, cashOf(v), bp);
      st.linkedVouchers.add(v.voucher_no);
    }
  }
}

function reconcileSapTally(invoices, vouchers, links) {
  const st = makeState(invoices, vouchers);
  findDuplicates(vouchers, st);
  passReference(st, vouchers, links);
  passPartyAmount(st, vouchers, links);
  passPartial(st, vouchers, links);
  passPartPair(st, vouchers, links);
  return st;
}
module.exports = { reconcileSapTally, isPartyVoucher, docTypeOf, isSettled, allowedRates };
