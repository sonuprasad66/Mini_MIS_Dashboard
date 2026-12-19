// Dashboard server. Reads ONLY the result tables (mis_monthly, exceptions, matches) that the output files were written from.
const path = require('path');
const express = require('express');
const Database = require('better-sqlite3');

function start(dbFile, port) {
  const db = new Database(dbFile, { readonly: true });
  const app = express();
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const allMis = () => db.prepare('SELECT month, json FROM mis_monthly ORDER BY month').all().map((r) => ({ month: r.month, ...JSON.parse(r.json) }));
  app.get('/api/months', (req, res) => res.json(allMis().map((m) => m.month)));
  app.get('/api/mis', (req, res) => {
    const row = allMis().find((m) => m.month === req.query.month);
    row ? res.json(row) : res.status(404).json({ error: 'month not found' });
  });
  app.get('/api/trend', (req, res) => res.json(allMis().map((m) => ({ month: m.month, revenue: m.revenue, expenses: m.expenses, net_cash_flow: m.net_cash_flow }))));
  // Exceptions of a month: the record's own date (voucher / bank line / invoice) decides the month.
  app.get('/api/exceptions', (req, res) => {
    const m = String(req.query.month || '') + '%';
    res.json(db.prepare(`
      SELECT e.* FROM exceptions e
      LEFT JOIN vouchers v ON e.source='tally' AND v.voucher_no=e.record_id
      LEFT JOIN bank_lines b ON e.source='bank' AND b.txn_id=e.record_id
      LEFT JOIN invoices i ON e.source='sap' AND i.doc_no=e.record_id
      WHERE COALESCE(v.date, b.txn_date, i.posting_date) LIKE ? ORDER BY e.exception_type, e.source, e.record_id`).all(m));
  });
  app.listen(port, () => console.log(`Dashboard: http://localhost:${port}`));
}
module.exports = { start };
