const { Command } = require('commander');
const { run } = require('./pipeline');

const program = new Command();
program.name('run').description('Zenalyst Mini MIS: reconcile SAP, Tally and bank data')
  .requiredOption('--input <folder>', 'folder with sap_invoices.csv, tally_vouchers.csv, bank_statement.csv')
  .requiredOption('--output <folder>', 'folder for matches.csv, exceptions.csv, mis_summary.json')
  .option('--db <file>', 'SQLite file (default: <output>/mis.db)')
  .option('--serve', 'keep running and serve the dashboard')
  .option('--reset', 'delete the database before running')
  .option('--port <n>', 'dashboard port', '3000')
  .parse(process.argv);

try {
  const opts = program.opts();
  const { db, dbFile } = run(opts);
  if (opts.serve) require('./server').start(dbFile, Number(opts.port));
  else db.close();
} catch (e) {
  console.error('Error: ' + e.message);
  process.exit(1);
}
