# Zenalyst Mini MIS

Reads SAP invoices, Tally vouchers and a bank statement, stores them in SQLite, links invoice -> voucher -> bank line,
flags exceptions, computes monthly MIS figures and shows them on a small dashboard.

## Run

Needs Node.js 20+. The `run` script installs dependencies on first use.

```
./run --input <folder> --output <folder>            # writes the 3 files, then exits
./run --input <folder> --output <folder> --serve    # also starts the dashboard (http://localhost:3000)
./run ... --reset                                   # delete the DB first   (--db <file>, --port <n> also available)
```
Windows: `run.cmd` with the same arguments.

Input folder: `sap_invoices.csv`, `tally_vouchers.csv`, `bank_statement.csv` (optional `opening_balances.json`).
Output folder: `matches.csv`, `exceptions.csv`, `mis_summary.json` (+ `mis.db`, the SQLite file).

Tests: `npm test`. July check against the answer key: `node scripts/score_july.js <output> <answer_key_july>` (add `VERBOSE=1` for diffs).

## How it works

`ingest` (CSV -> raw_* tables + clean tables, upsert) -> `reconcile` (passes) -> `exceptions` -> `mis` -> `output` (DB -> files) -> optional `server`.
Everything is recomputed from all rows in the DB on each run, so running twice (or adding a new month) never duplicates anything.
Money is kept as integer paise; dates are parsed from every format seen (`DD.MM.YYYY`, `D-Mon-YY`, `DD/MM/YYYY`, ISO). All tunable numbers are in `src/config.js`.

## Matching rules (in order; each pass only sees what is left)

| # | Pass | Rule | Type / confidence |
|---|------|------|-------------------|
| 0 | Duplicates | same voucher type, ledger, amount and narration within 7 days: later copy is excluded from matching and flagged | - |
| 1 | `passReference` | invoice reference in narration exists in SAP, party name agrees, amount = gross - TDS (or within Rs 50 for entry typos); "part payment" with a reference links without amount check | exact 1.0 |
| 2 | `passPartyAmount` | no usable reference: same party, direction, invoice not later than voucher, amount = gross - TDS for one invoice (or a sum of 2-3). Several equal answers: `review` links, no guess | fuzzy 0.85 / review 0.4 |
| 3 | `passPartial` / `passPartPair` | a "part payment" that exactly completes a part-paid invoice, or two part vouchers that add up to one invoice | fuzzy 0.8 |
| 4 | `passBankExact` | Tally <-> bank: same amount and direction, bank date -7..+10 days of voucher (cheque number match: up to +40), and party name / reference / cheque no. / keyword (rent, GST, loan...) agrees. Ties: `review` | exact 1.0 |
| 5 | `passBankGroup` | one bank line = sum of 2-4 vouchers of one party (up to Rs 100 short) | fuzzy 0.8 |
| 6 | `passBankLoose` | same party, window, amount differs by up to Rs 1000 (bank charges, typo): linked and flagged `amount_mismatch` | fuzzy 0.8 |
| 7 | `passJournal` | monthly journal -> every charge line of the month (returned-cheque / cheque-book lines only if needed to make the total match); interest journal -> interest credit | fuzzy 0.8 / exact 1.0 |

Amount is never used alone. TDS = rate x NET rounded to the rupee; rates found in the data: 0.1%, 1%, 2% (customers 2%), 10%.
Once a party's rate is proven by an exact match it is reused for that party. Party names are compared token by token
(legal suffixes removed; truncation, shared stems like painters/painting and acronyms like RMC = Ready Mix Concrete allowed).

## Exceptions (one per record, priority duplicate > amount_mismatch > needs_review > unmatched)

* `duplicate`: later copy of a voucher. `amount_mismatch`: on the Tally voucher when the linked bank amount differs.
* `needs_review`: ambiguous candidates (review links). `unmatched`: bank line with no Tally voucher; voucher with no bank line;
  party voucher with no SAP invoice. Unpaid invoices and salary/GST/rent/loan vouchers without SAP invoice are NOT exceptions.

## MIS definitions and judgement calls

As in the brief. Months come from the bank statement. An invoice is settled by month end when cash from linked vouchers dated by then
plus TDS (the party's proven rate) covers gross within Rs 1; otherwise it counts at full gross (also when partly paid).
Review links do not count as links (a review-only bank line stays unreconciled). Ties in top-5 vendors are broken by name.
matches.csv / exceptions.csv contain all months in the input.

## July result (against the answer key)

Links F1 100%, exceptions F1 100%, MIS 9/9 figures within Rs 1.

## Assumptions and limitations

* Rules were tuned on July; Aug/Sep have extra cases (part-payment pairs, grouped receipts with bank deductions) handled by general rules, but October may hold unseen kinds.
* A first part payment with no reference and no partner yet is left `unmatched` (it links once the second part arrives in later data).
* A Receipt voucher with a payment-style narration (wrong voucher type) is flagged `unmatched`, not forced.
* Group-with-deduction vouchers are all flagged `amount_mismatch`.
* No LLM is used; output is fully deterministic. Design for scale: `docs/DESIGN_NOTE.md`.
# Mini_MIS_Dashboard
