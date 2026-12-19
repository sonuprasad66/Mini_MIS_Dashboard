# Zenalyst Mini MIS

Reads SAP invoices, Tally vouchers and a bank statement, stores them in SQLite, links invoice -> voucher -> bank line,
flags exceptions, computes monthly MIS figures and shows them on a small dashboard.

## Installation

### 1. Requirements

* **Node.js 20 or newer** and **npm** (comes with Node). Check with `node -v` and `npm -v`.
  Install from https://nodejs.org if missing (Linux/macOS: or use `nvm install 20`).
* **Git**, only to clone the repository.
* Linux, macOS or Windows. No database server is needed: SQLite runs inside the app (`better-sqlite3`).
* Internet access on the first run only, to download the npm packages. The dashboard chart library is bundled in `public/vendor`, so the dashboard works offline.

### 2. Clone the repository and go into the folder

```bash
git clone <https://github.com/sonuprasad66/Mini_MIS_Dashboard.git>
cd <Mini_MIS_Dashboard>
```

Replace `<repository-url>` with the URL of this repository and `<repository-folder>` with the folder name git creates
(the repository name). All commands below are run from inside this folder.

### 3. Install dependencies

```bash
npm install
```

This installs `better-sqlite3`, `csv-parse`, `commander`, `express` and `chart.js` into `node_modules/`.
You can skip this step: the `run` script runs `npm install` by itself the first time if `node_modules/` is missing.

If `better-sqlite3` fails to install, it could not download a ready-made binary for your system and is compiling it instead. Install build tools and retry:

* Ubuntu/Debian: `sudo apt install build-essential python3`
* macOS: `xcode-select --install`
* Windows: install "Desktop development with C++" from Visual Studio Build Tools, or use Node 20 LTS, which normally downloads a prebuilt binary

### 4. Environment setup

* **No environment variables, API keys or `.env` file are needed.**
* No config file to edit. Input and output paths are passed on the command line; tunable numbers (date windows, tolerances, TDS rates) are in `src/config.js`.
* On Linux/macOS make the launcher executable if needed: `chmod +x run`.
* Prepare an **input folder** (anywhere on your machine) containing `sap_invoices.csv`, `tally_vouchers.csv` and `bank_statement.csv`
  (optional: `opening_balances.json`). The data files are not part of the repository.
* The **output folder** is created automatically if it does not exist.

### 5. Check the installation

```bash
npm test
./run --input <input-folder> --output <output-folder>
```

`npm test` runs the unit tests (the end-to-end test is skipped when the data folder is not found next to the project; set `MIS_DATA=<input-folder>` to run it).
The second command should print five steps (`[1/5]` to `[5/5]`) and create `matches.csv`, `exceptions.csv` and `mis_summary.json` in the output folder.
On Windows use `run.cmd` instead of `./run`. See the next section for all options, including the dashboard (`--serve`).

### Quick start (all steps in one place)

```bash
git clone <repository-url> && cd <repository-folder>
npm install
./run --input /path/to/input --output /path/to/output --serve
# open http://localhost:3000
```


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
