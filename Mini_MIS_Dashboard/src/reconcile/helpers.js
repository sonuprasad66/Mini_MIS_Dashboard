// Shared helpers: dates, TDS maths, party lookup, link collection.
const cfg = require('../config');
const { nameSimilarity } = require('../parse');

const dayNum = (iso) => Math.round(Date.parse(iso + 'T00:00:00Z') / 864e5);
const daysBetween = (fromIso, toIso) => dayNum(toIso) - dayNum(fromIso);
const cashOf = (v) => v.debit_paise || v.credit_paise;

// TDS = rate x NET, rounded to the whole rupee (the data does it this way). Integer maths only.
function tdsPaise(netPaise, bp) {
  return Math.floor((netPaise * bp + 500000) / 1000000) * 100;
}

// Does cash == sum(gross) - TDS for some allowed rate? Returns the rate (bp) that fits, or null.
function fitRate(cash, invs, rates, tolerance = cfg.TDS_TOLERANCE_PAISE) {
  const gross = invs.reduce((a, i) => a + i.gross_paise, 0);
  let best = null;
  for (const bp of rates) {
    const tds = invs.reduce((a, i) => a + tdsPaise(i.net_paise, bp), 0);
    const diff = Math.abs(gross - tds - cash);
    if (diff <= tolerance && (!best || diff < best.diff)) best = { bp, diff };
  }
  return best ? best.bp : null;
}

// Collects links. One group per Tally voucher (all its links share a match_id).
class Links {
  constructor() { this.list = []; this.keys = new Set(); }
  add(group, left, right, type, confidence, reason) {
    const k = `${left.s}:${left.id}|${right.s}:${right.id}`;
    if (this.keys.has(k)) return;
    this.keys.add(k);
    this.list.push({ group, left, right, type, confidence, reason });
  }
}

// Which SAP party does a Tally ledger name refer to? null if none or ambiguous.
function makePartyFinder(invoices) {
  const parties = new Map(); // "type|id" -> {id,type,name}
  for (const i of invoices) parties.set(`${i.doc_type}|${i.party_id}`, { id: i.party_id, type: i.doc_type, name: i.party_name });
  const cache = new Map();
  return function partyOf(ledger, docType) {
    const ck = `${docType}|${ledger}`;
    if (cache.has(ck)) return cache.get(ck);
    const scored = [...parties.values()].filter((p) => p.type === docType)
      .map((p) => ({ p, s: nameSimilarity(ledger, p.name) })).sort((a, b) => b.s - a.s);
    let res = null;
    if (scored.length && scored[0].s >= cfg.NAME_THRESHOLD && (scored.length === 1 || scored[1].s < scored[0].s)) res = scored[0].p.id;
    cache.set(ck, res);
    return res;
  };
}

module.exports = { daysBetween, cashOf, tdsPaise, fitRate, Links, makePartyFinder };
