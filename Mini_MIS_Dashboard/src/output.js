// Saves results to the DB, then writes the 3 output files FROM THE DB so files and dashboard cannot disagree.
const fs = require('fs');
const path = require('path');

const esc = (v) => { const s = String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const conf = (c) => (Number.isInteger(c) ? c.toFixed(1) : String(c));

function saveResults(db, matches, exceptions, mis) {
  db.transaction(() => {
    db.exec('DELETE FROM matches; DELETE FROM exceptions; DELETE FROM mis_monthly;');
    const m = db.prepare('INSERT INTO matches VALUES (?,?,?,?,?,?,?,?)');
    for (const r of matches) m.run(r.match_id, r.left_source, r.left_id, r.right_source, r.right_id, r.match_type, r.confidence, r.reason);
    const e = db.prepare('INSERT INTO exceptions VALUES (?,?,?,?)');
    for (const r of exceptions) e.run(r.source, r.record_id, r.exception_type, r.note);
    const s = db.prepare('INSERT INTO mis_monthly VALUES (?,?)');
    for (const [k, v] of Object.entries(mis)) s.run(k, JSON.stringify(v));
  })();
}

function writeOutputs(db, outDir) {
  const lines = [['match_id,left_source,left_id,right_source,right_id,match_type,confidence,reason']];
  for (const r of db.prepare('SELECT * FROM matches ORDER BY match_id, left_source, left_id, right_id').all())
    lines.push([r.match_id, r.left_source, r.left_id, r.right_source, r.right_id, r.match_type, conf(r.confidence), r.reason].map(esc).join(','));
  fs.writeFileSync(path.join(outDir, 'matches.csv'), lines.join('\n') + '\n');

  const ex = [['source,record_id,exception_type,note']];
  for (const r of db.prepare('SELECT * FROM exceptions ORDER BY source, record_id').all())
    ex.push([r.source, r.record_id, r.exception_type, r.note].map(esc).join(','));
  fs.writeFileSync(path.join(outDir, 'exceptions.csv'), ex.join('\n') + '\n');

  const mis = {};
  for (const r of db.prepare('SELECT * FROM mis_monthly ORDER BY month').all()) mis[r.month] = JSON.parse(r.json);
  fs.writeFileSync(path.join(outDir, 'mis_summary.json'), JSON.stringify(mis, null, 2) + '\n');
}
module.exports = { saveResults, writeOutputs };
