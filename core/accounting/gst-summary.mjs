import { csvRow, decimalAmount } from "./financial-reports.mjs";

const fail = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
const validDate = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(`${value}T00:00:00Z`)) && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const SALE_AMOUNTS = ["taxableMinor", "cgstMinor", "sgstMinor", "igstMinor", "cessMinor", "totalMinor"];
const DOCUMENTS = { gst_tax_invoice: "GST tax invoice", bill_of_supply: "Bill of supply", non_gst_invoice: "Non-GST invoice" };
export const GST_SUMMARY_NOTES = [
  "Working summary for your accountant, not a GST return.",
  "Supplier bills record GST as one amount, so input credit is not split into CGST, SGST and IGST. Check that each credit is allowed.",
  "Credit notes are listed without changing the tax. Your accountant decides any tax adjustment.",
  "Entries typed straight into the ledger are not included.",
];

// Uses only documents already posted to the ledger. A reversed supplier bill or credit note stays
// in its own month and is taken off in the month it was reversed, the same way the ledger does it.
export function buildGstSummary({ sales = [], invoices = [], credits = [], bills = [] }, { from, to } = {}) {
  if (!validDate(from) || !validDate(to) || to < from) fail("Choose a valid report period");
  const inside = (date) => date >= from && date <= to;
  const saleRows = [];
  for (const sale of sales) {
    if (sale.status !== "issued" || !inside(sale.issueDate)) continue;
    const rates = new Map(); // one row per GST rate on the bill
    for (const line of sale.lines) {
      const row = rates.get(line.gstRateBasisPoints) ?? { date: sale.issueDate, number: sale.number, document: `${DOCUMENTS[sale.mode]}${sale.reverseCharge ? " (reverse charge)" : ""}`, customer: sale.customerSnapshot.name, gstin: sale.customerSnapshot.gstin ?? "", placeOfSupply: sale.placeOfSupplyStateCode ?? "", hsnSac: new Set(), rateBasisPoints: line.gstRateBasisPoints, ...Object.fromEntries(SALE_AMOUNTS.map((key) => [key, 0])) };
      if (line.hsnSac) row.hsnSac.add(line.hsnSac);
      for (const key of SALE_AMOUNTS) row[key] += line[key];
      rates.set(line.gstRateBasisPoints, row);
    }
    saleRows.push(...[...rates.values()].map((row) => ({ ...row, hsnSac: [...row.hsnSac].join(" ") })));
  }
  for (const invoice of invoices) {
    if (!invoice.ledgerJournalId || !inside(invoice.issueDate)) continue;
    const tax = invoice.tax ?? { taxableMinor: invoice.totalMinor };
    saleRows.push({ date: invoice.issueDate, number: invoice.number, document: invoice.tax ? "GST invoice" : "Invoice without GST", customer: invoice.customerSnapshot.name, gstin: invoice.customerSnapshot.gstin ?? "", placeOfSupply: tax.placeOfSupplyStateCode ?? "", hsnSac: tax.hsnSac ?? "", rateBasisPoints: tax.rateBasisPoints ?? 0, taxableMinor: tax.taxableMinor, cgstMinor: tax.cgstMinor ?? 0, sgstMinor: tax.sgstMinor ?? 0, igstMinor: tax.igstMinor ?? 0, cessMinor: 0, totalMinor: invoice.totalMinor });
  }
  const numbers = new Map(invoices.map((invoice) => [invoice.id, invoice.number]));
  const creditRows = [];
  for (const credit of credits) {
    if (credit.status !== "posted") continue;
    const row = (date, sign, reason) => { if (inside(date)) creditRows.push({ date, number: credit.number, invoice: numbers.get(credit.invoiceId) ?? "", reason, amountMinor: sign * credit.amountMinor }); };
    row(credit.accountingDate, 1, credit.reason);
    if (credit.reversal?.status === "posted") row(credit.reversal.accountingDate, -1, "Reversed");
  }
  const purchaseRows = [];
  for (const bill of bills) {
    if (!bill.ledgerJournalId) continue;
    const row = (date, sign, note) => { if (inside(date)) purchaseRows.push({ date, number: bill.number, reference: bill.invoiceReference, supplier: bill.supplierSnapshot.name, gstin: bill.supplierSnapshot.gstin ?? "", note, taxableMinor: sign * (bill.totalMinor - (bill.taxMinor ?? 0)), taxMinor: sign * (bill.taxMinor ?? 0), totalMinor: sign * bill.totalMinor }); };
    row(bill.issueDate, 1, "");
    if (bill.reversal?.status === "posted") row(bill.reversal.accountingDate, -1, "Reversed");
  }
  for (const rows of [saleRows, creditRows, purchaseRows]) rows.sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number));

  const months = [];
  for (let month = from.slice(0, 7); month <= to.slice(0, 7);) {
    months.push(monthTotals(month, saleRows, creditRows, purchaseRows));
    if (months.length > 120) fail("Choose a period of at most ten years");
    const [year, number] = month.split("-").map(Number); month = number === 12 ? `${year + 1}-01` : `${year}-${String(number + 1).padStart(2, "0")}`;
  }
  return { from, to, notes: GST_SUMMARY_NOTES, months, total: monthTotals("", saleRows, creditRows, purchaseRows), sales: saleRows, creditNotes: creditRows, purchases: purchaseRows };
}

function monthTotals(month, sales, creditNotes, purchases) {
  const sum = (rows, key) => rows.filter((row) => row.date.startsWith(month)).reduce((total, row) => total + row[key], 0);
  const totals = { month, salesTaxableMinor: sum(sales, "taxableMinor"), cgstMinor: sum(sales, "cgstMinor"), sgstMinor: sum(sales, "sgstMinor"), igstMinor: sum(sales, "igstMinor"), cessMinor: sum(sales, "cessMinor"), creditNotesMinor: sum(creditNotes, "amountMinor"), purchasesTaxableMinor: sum(purchases, "taxableMinor"), inputCreditMinor: sum(purchases, "taxMinor") };
  const outputTaxMinor = totals.cgstMinor + totals.sgstMinor + totals.igstMinor + totals.cessMinor;
  return { ...totals, outputTaxMinor, differenceMinor: outputTaxMinor - totals.inputCreditMinor };
}

export function gstSummaryCsv(summary) {
  const m = (minor) => decimalAmount(minor, 2); const rate = (basisPoints) => decimalAmount(basisPoints, 2);
  const monthRow = (label, row) => csvRow(label, m(row.salesTaxableMinor), m(row.cgstMinor), m(row.sgstMinor), m(row.igstMinor), m(row.cessMinor), m(row.outputTaxMinor), m(row.creditNotesMinor), m(row.purchasesTaxableMinor), m(row.inputCreditMinor), m(row.differenceMinor));
  const rows = [
    csvRow("Report", "GST summary"), csvRow("From", summary.from), csvRow("To", summary.to), csvRow("Currency", "INR"), ...summary.notes.map((note) => csvRow("Note", note)), "",
    csvRow("Month", "Sales before tax", "CGST", "SGST", "IGST", "Cess", "Tax on sales", "Credit notes", "Purchases before tax", "GST input credit", "Tax on sales less input credit"),
    ...summary.months.map((row) => monthRow(row.month, row)), monthRow("Total", summary.total), "",
    csvRow("SALES"), csvRow("Date", "Number", "Document", "Customer", "Customer GSTIN", "Place of supply", "HSN/SAC", "GST rate %", "Before tax", "CGST", "SGST", "IGST", "Cess", "Total"),
    ...summary.sales.map((row) => csvRow(row.date, row.number, row.document, row.customer, row.gstin, row.placeOfSupply, row.hsnSac, rate(row.rateBasisPoints), ...SALE_AMOUNTS.map((key) => m(row[key])))), "",
    csvRow("CREDIT NOTES"), csvRow("Date", "Number", "Invoice", "Reason", "Amount"),
    ...summary.creditNotes.map((row) => csvRow(row.date, row.number, row.invoice, row.reason, m(row.amountMinor))), "",
    csvRow("PURCHASES"), csvRow("Date", "Number", "Supplier invoice", "Supplier", "Supplier GSTIN", "Note", "Before tax", "GST input credit", "Total"),
    ...summary.purchases.map((row) => csvRow(row.date, row.number, row.reference, row.supplier, row.gstin, row.note, m(row.taxableMinor), m(row.taxMinor), m(row.totalMinor))),
  ];
  return `${rows.join("\r\n")}\r\n`;
}
