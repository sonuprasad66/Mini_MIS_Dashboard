// Small pure parsing helpers: dates, amounts, names, references.
const MONTHS = { jan:1, feb:2, mar:3, apr:4, may:5, jun:6, jul:7, aug:8, sep:9, oct:10, nov:11, dec:12 };
const pad = (n) => String(n).padStart(2, '0');

// Day always comes first. Returns YYYY-MM-DD or throws with the bad value.
function parseDate(text) {
  const s = String(text || '').trim();
  let m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  if ((m = /^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/.exec(s))) return `${year(m[3])}-${pad(m[2])}-${pad(m[1])}`;
  if ((m = /^(\d{1,2})[- ]([A-Za-z]{3})[A-Za-z]*[- ](\d{2,4})$/.exec(s)) && MONTHS[m[2].toLowerCase()])
    return `${year(m[3])}-${pad(MONTHS[m[2].toLowerCase()])}-${pad(m[1])}`;
  throw new Error(`Cannot parse date "${text}"`);
}
function year(y) { return y.length === 2 ? `20${y}` : y; }

// "16,11,944.26" -> 161194426 (integer paise). Parsed from the string, no float maths.
function parseAmountToPaise(text) {
  const s = String(text == null ? '' : text).replace(/[,\s₹]/g, '');
  if (s === '') return 0;
  const m = /^(-)?(\d*)(?:\.(\d*))?$/.exec(s);
  if (!m) throw new Error(`Cannot parse amount "${text}"`);
  const paise = Number(m[2] || 0) * 100 + Number(((m[3] || '') + '00').slice(0, 2));
  return m[1] ? -paise : paise;
}

const NOISE = new Set(['pvt', 'ltd', 'limited', 'private', 'llp', 'co', 'company', 'and', 'the', 'sri', 'shri', 'm/s', 'ms']);
// Lowercase, strip punctuation and legal suffixes so different spellings become comparable.
function nameTokens(text) {
  return String(text || '').toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]/g, ' ')
    .split(/\s+/).filter((t) => t && !NOISE.has(t));
}
function normalizeName(text) { return nameTokens(text).join(' '); }

// Do two name tokens refer to the same word? Equal, truncated ("soc"/"society"), or same stem ("painters"/"painting").
function tokenMatch(x, y) {
  if (x === y) return true;
  if (x.length >= 3 && y.length >= 3 && (x.startsWith(y) || y.startsWith(x))) return true;
  let n = 0;
  while (n < x.length && n < y.length && x[n] === y[n]) n++;
  return n >= 3 && Math.min(x.length, y.length) >= 4 && n / Math.min(x.length, y.length) >= 0.6;
}
// Is token t an acronym of consecutive words in the list ("rmc" = ready mix concrete)?
function isAcronym(t, list) {
  if (t.length < 2 || t.length > 4) return false;
  for (let i = 0; i + t.length <= list.length; i++) if (list.slice(i, i + t.length).map((w) => w[0]).join('') === t) return true;
  return false;
}
// Share of tokens in `a` found in `b`.
function coverage(a, b) {
  if (!a.length) return 0;
  return a.filter((t) => b.some((y) => tokenMatch(t, y)) || isAcronym(t, b)).length / a.length;
}
// Similarity 0..1: coverage of the shorter name by the longer one.
function nameSimilarity(a, b) {
  const ta = nameTokens(a), tb = nameTokens(b);
  if (!ta.length || !tb.length) return 0;
  return ta.length <= tb.length ? coverage(ta, tb) : coverage(tb, ta);
}
// Share of the ledger's name tokens that appear in a (possibly truncated) bank description.
function nameInText(name, text) { return coverage(nameTokens(name), nameTokens(text)); }

// Finds invoice refs in free text: "Inv 2113"/"INV-2113"/"INV2113" -> INV-2113 ; "SBC/897/26-27" as is.
function extractRefs(text) {
  const t = String(text || '').toUpperCase();
  const refs = new Set();
  // "Inv 2137, 3125" : numbers after an INV reference, separated by commas, are more invoices.
  for (const m of t.matchAll(/INV[\s\-_:#]*(\d{3,5}(?:\s*,\s*\d{3,5}(?![\d/]))*)/g))
    for (const n of m[1].split(/\s*,\s*/)) refs.add(`INV-${n}`);
  for (const m of t.matchAll(/\b([A-Z]{2,6})\/(\d{1,5})\/(\d{2})-(\d{2})\b/g)) refs.add(`${m[1]}/${m[2]}/${m[3]}-${m[4]}`);
  return [...refs];
}
// Bare numbers (e.g. "636" or "2112" in a bank description) need party context to be used.
function bareNumbers(text) {
  return [...String(text || '').matchAll(/(?<![\d/\-A-Z])(\d{3,4})(?![\d/])/g)].map((m) => m[1]);
}

const toRupees = (paise) => Math.round(paise) / 100;
module.exports = { nameInText, parseDate, parseAmountToPaise, normalizeName, nameSimilarity, extractRefs, bareNumbers, toRupees };
