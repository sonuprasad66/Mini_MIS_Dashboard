const inr = (n) => '₹' + Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const get = (url) => fetch(url).then((r) => r.json());

async function loadMonth(month) {
  const m = await get('/api/mis?month=' + month);
  const cards = [['Revenue', m.revenue], ['Expenses', m.expenses], ['Net cash flow', m.net_cash_flow], ['Closing bank balance', m.closing_bank_balance],
    ['Receivables outstanding', m.receivables_outstanding], ['Payables outstanding', m.payables_outstanding], ['Unreconciled amount', m.unreconciled_amount]];
  document.getElementById('cards').innerHTML = cards.map(([k, v]) => `<div class="card"><small>${k}</small><b>${inr(v)}</b></div>`).join('') +
    `<div class="card"><small>Unreconciled bank lines</small><b>${m.unreconciled_count}</b></div>`;
  document.getElementById('vendors').innerHTML = '<tr><th>Vendor</th><th>Net amount</th></tr>' +
    m.top_5_vendors.map((v) => `<tr><td>${v.vendor}</td><td class="n">${inr(v.net_amount)}</td></tr>`).join('');
  await loadExceptions(month);
}

async function loadExceptions(month) {
  const type = document.getElementById('type').value;
  const rows = (await get('/api/exceptions?month=' + month)).filter((r) => !type || r.exception_type === type);
  document.getElementById('exceptions').innerHTML = '<tr><th>Source</th><th>Record</th><th>Type</th><th>Note</th></tr>' +
    rows.map((r) => `<tr><td>${r.source}</td><td>${r.record_id}</td><td>${r.exception_type}</td><td>${r.note}</td></tr>`).join('');
}

async function init() {
  const months = await get('/api/months');
  const sel = document.getElementById('month');
  sel.innerHTML = months.map((m) => `<option>${m}</option>`).join('');
  sel.value = months[months.length - 1];
  sel.onchange = () => loadMonth(sel.value);
  document.getElementById('type').onchange = () => loadExceptions(sel.value);
  const t = await get('/api/trend');
  new Chart(document.getElementById('trend'), {
    type: 'bar',
    data: { labels: t.map((x) => x.month), datasets: [
      { label: 'Revenue', data: t.map((x) => x.revenue), backgroundColor: '#2d7ff9' },
      { label: 'Expenses', data: t.map((x) => x.expenses), backgroundColor: '#f59e0b' },
      { label: 'Net cash flow', data: t.map((x) => x.net_cash_flow), type: 'line', borderColor: '#10b981' }] },
  });
  loadMonth(sel.value);
}
init();
