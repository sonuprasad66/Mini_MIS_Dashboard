// All tunable numbers live here so they are easy to find and explain.
module.exports = {
  // Bank date can be a few days after the voucher (cheques longer) or, when books are written late, a few days before.
  BANK_DAYS_BEFORE: 7,
  BANK_DAYS_AFTER: 10,
  // Voucher must not be older than the invoice by more than this (payment before invoice is odd).
  VOUCHER_DAYS_BEFORE_INVOICE: 0,
  // TDS rates seen in the data, in basis points of NET (10 = 0.1%, 100 = 1%, 200 = 2%, 1000 = 10%).
  TDS_RATES_BP: [0, 10, 100, 200, 1000],
  // Rounding of TDS to whole rupees can differ by a rupee in a few cases.
  TDS_TOLERANCE_PAISE: 100,
  // When reference AND party agree, allow the voucher amount to be off by this much (typos in entry).
  REF_AMOUNT_TOLERANCE_PAISE: 5000,
  // One bank line for several vouchers may be this much short (sender's bank charges).
  GROUP_DIFF_MAX_PAISE: 10000,
  // Bank-side tolerance for "amounts differ slightly" (customer's bank deducted charges), in paise.
  BANK_DIFF_MAX_PAISE: 100000,
  // Minimum name similarity (0..1) to say two party names are the same company.
  NAME_THRESHOLD: 0.6,
  // Cheques clear slowly, so the cheque-number match gets a longer window.
  CHEQUE_DAYS_AFTER: 40,
  // Two vouchers this close in days with same party/amount/narration are one payment entered twice.
  DUPLICATE_DAYS: 7,
  // Completing a part payment: remaining amount must match within this (rounding of the split).
  PART_TOLERANCE_PAISE: 500,
  // Largest subset of invoices one voucher may settle without a reference.
  MAX_INVOICES_PER_VOUCHER: 3,
};
