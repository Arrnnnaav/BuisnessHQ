const NATURAL_CREDIT = new Set(["liability", "equity", "revenue"]);
const clone = (value) => structuredClone(value);
const fail = (message, status = 400) => { throw Object.assign(new Error(message), { status }); };
const date = (value, label) => { if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) fail(`${label} must use YYYY-MM-DD`); const parsed = new Date(`${value}T00:00:00Z`); if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) fail(`${label} is invalid`); return value; };
const add = (left, right) => { const result = left + right; if (!Number.isSafeInteger(result)) fail("Report amount is too large"); return result; };
const natural = (type, debitMinor, creditMinor) => NATURAL_CREDIT.has(type) ? creditMinor - debitMinor : debitMinor - creditMinor;
const accountRow = (account, amountMinor) => ({ id: account.id, code: account.code, name: account.name, type: account.type, amountMinor });

function snapshot(input) {
  if (!input) fail("Initialize accounting before creating financial reports", 409);
  if (input.integrity?.valid !== true) fail("Ledger integrity must pass before creating financial reports", 409);
  if (typeof input.functionalCurrency !== "string" || !input.functionalCurrency || !Array.isArray(input.accounts) || !Array.isArray(input.entries)) fail("Ledger snapshot is invalid");
  return input;
}

function totalsByAccount(ledger, predicate) {
  const totals = new Map(ledger.accounts.map((account) => [account.id, { debitMinor: 0, creditMinor: 0 }]));
  for (const entry of ledger.entries) if (predicate(entry)) for (const line of entry.lines) {
    const total = totals.get(line.accountId); if (!total) fail("Ledger snapshot refers to an unknown account");
    if (line.side === "debit") total.debitMinor = add(total.debitMinor, line.amountMinor); else if (line.side === "credit") total.creditMinor = add(total.creditMinor, line.amountMinor); else fail("Ledger snapshot contains an invalid journal side");
  }
  return totals;
}

export function buildFinancialReports(input, { from, to } = {}) {
  const ledger = snapshot(input); from = date(from, "Report start"); to = date(to, "Report end"); if (from > to) fail("Report start must be on or before report end");
  const accounts = [...ledger.accounts].sort((left, right) => left.code.localeCompare(right.code));
  const periodEntries = ledger.entries.filter((entry) => entry.accountingDate >= from && entry.accountingDate <= to).sort((left, right) => left.accountingDate.localeCompare(right.accountingDate) || left.sequence - right.sequence);
  const opening = totalsByAccount(ledger, (entry) => entry.accountingDate < from); const period = totalsByAccount(ledger, (entry) => entry.accountingDate >= from && entry.accountingDate <= to); const through = totalsByAccount(ledger, (entry) => entry.accountingDate <= to);
  const generalAccounts = accounts.map((account) => {
    const openingTotals = opening.get(account.id); const periodTotals = period.get(account.id); let runningNaturalMinor = natural(account.type, openingTotals.debitMinor, openingTotals.creditMinor);
    const entries = periodEntries.flatMap((entry) => entry.lines.filter((line) => line.accountId === account.id).map((line) => {
      runningNaturalMinor = add(runningNaturalMinor, NATURAL_CREDIT.has(account.type) ? (line.side === "credit" ? line.amountMinor : -line.amountMinor) : (line.side === "debit" ? line.amountMinor : -line.amountMinor));
      return { id: entry.id, lineNumber: line.lineNumber, sequence: entry.sequence, accountingDate: entry.accountingDate, description: entry.description, sourceReference: entry.sourceReference, debitMinor: line.side === "debit" ? line.amountMinor : 0, creditMinor: line.side === "credit" ? line.amountMinor : 0, runningNaturalMinor, reversalOf: entry.reversalOf ?? null };
    }));
    return { id: account.id, code: account.code, name: account.name, type: account.type, openingNaturalMinor: natural(account.type, openingTotals.debitMinor, openingTotals.creditMinor), periodDebitMinor: periodTotals.debitMinor, periodCreditMinor: periodTotals.creditMinor, closingNaturalMinor: natural(account.type, add(openingTotals.debitMinor, periodTotals.debitMinor), add(openingTotals.creditMinor, periodTotals.creditMinor)), entries };
  });

  const pnlRows = (type) => accounts.filter((account) => account.type === type).map((account) => accountRow(account, natural(account.type, period.get(account.id).debitMinor, period.get(account.id).creditMinor))).filter((row) => row.amountMinor !== 0);
  const revenue = pnlRows("revenue"); const expenses = pnlRows("expense"); const totalRevenueMinor = revenue.reduce((sum, row) => add(sum, row.amountMinor), 0); const totalExpenseMinor = expenses.reduce((sum, row) => add(sum, row.amountMinor), 0); const netProfitMinor = add(totalRevenueMinor, -totalExpenseMinor);
  const balanceRows = (type) => accounts.filter((account) => account.type === type).map((account) => accountRow(account, natural(account.type, through.get(account.id).debitMinor, through.get(account.id).creditMinor))).filter((row) => row.amountMinor !== 0);
  const assets = balanceRows("asset"); const liabilities = balanceRows("liability"); const equity = balanceRows("equity");
  const totalAssetsMinor = assets.reduce((sum, row) => add(sum, row.amountMinor), 0); const totalLiabilitiesMinor = liabilities.reduce((sum, row) => add(sum, row.amountMinor), 0); const accountEquityMinor = equity.reduce((sum, row) => add(sum, row.amountMinor), 0);
  const cumulativeRevenueMinor = accounts.filter((account) => account.type === "revenue").reduce((sum, account) => add(sum, natural(account.type, through.get(account.id).debitMinor, through.get(account.id).creditMinor)), 0);
  const cumulativeExpenseMinor = accounts.filter((account) => account.type === "expense").reduce((sum, account) => add(sum, natural(account.type, through.get(account.id).debitMinor, through.get(account.id).creditMinor)), 0);
  const currentEarningsMinor = add(cumulativeRevenueMinor, -cumulativeExpenseMinor); const totalEquityMinor = add(accountEquityMinor, currentEarningsMinor); const totalLiabilitiesAndEquityMinor = add(totalLiabilitiesMinor, totalEquityMinor); const differenceMinor = add(totalAssetsMinor, -totalLiabilitiesAndEquityMinor);
  return clone({ currency: ledger.functionalCurrency, from, to, generalLedger: { from, to, accounts: generalAccounts }, profitAndLoss: { from, to, revenue, expenses, totalRevenueMinor, totalExpenseMinor, netProfitMinor }, balanceSheet: { asOf: to, assets, liabilities, equity, currentEarningsMinor, totalAssetsMinor, totalLiabilitiesMinor, accountEquityMinor, totalEquityMinor, totalLiabilitiesAndEquityMinor, differenceMinor, isBalanced: differenceMinor === 0 } });
}

const csvCell = (value) => {
  let text = String(value ?? ""); if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
const csvRow = (...values) => values.map(csvCell).join(",");

export function financialReportCsv(report, type) {
  if (!report || typeof report !== "object") fail("Financial report is required"); const rows = [];
  if (type === "profit-and-loss") {
    rows.push(csvRow("Report", "Profit and loss"), csvRow("From", report.from), csvRow("To", report.to), csvRow("Currency", report.currency), "", csvRow("Code", "Account", "Amount minor units"));
    for (const row of report.profitAndLoss.revenue) rows.push(csvRow(row.code, row.name, row.amountMinor)); rows.push(csvRow("", "Total revenue", report.profitAndLoss.totalRevenueMinor));
    for (const row of report.profitAndLoss.expenses) rows.push(csvRow(row.code, row.name, row.amountMinor)); rows.push(csvRow("", "Total expenses", report.profitAndLoss.totalExpenseMinor), csvRow("", "Net profit or loss", report.profitAndLoss.netProfitMinor));
  } else if (type === "balance-sheet") {
    rows.push(csvRow("Report", "Balance sheet"), csvRow("As of", report.to), csvRow("Currency", report.currency), "", csvRow("Section", "Code", "Account", "Amount minor units"));
    for (const [section, values] of [["Asset", report.balanceSheet.assets], ["Liability", report.balanceSheet.liabilities], ["Equity", report.balanceSheet.equity]]) for (const row of values) rows.push(csvRow(section, row.code, row.name, row.amountMinor));
    rows.push(csvRow("Equity", "", "Current earnings", report.balanceSheet.currentEarningsMinor), csvRow("", "", "Total assets", report.balanceSheet.totalAssetsMinor), csvRow("", "", "Total liabilities and equity", report.balanceSheet.totalLiabilitiesAndEquityMinor), csvRow("", "", "Difference", report.balanceSheet.differenceMinor));
  } else if (type === "general-ledger") {
    rows.push(csvRow("Report", "General ledger"), csvRow("From", report.from), csvRow("To", report.to), csvRow("Currency", report.currency), "", csvRow("Account code", "Account", "Type", "Opening natural balance", "Period debits", "Period credits", "Closing natural balance", "Date", "Sequence", "Description", "Source reference", "Debit", "Credit", "Running natural balance"));
    for (const account of report.generalLedger.accounts) { if (!account.entries.length && account.openingNaturalMinor === 0) continue; rows.push(csvRow(account.code, account.name, account.type, account.openingNaturalMinor, account.periodDebitMinor, account.periodCreditMinor, account.closingNaturalMinor)); for (const entry of account.entries) rows.push(csvRow(account.code, account.name, account.type, "", "", "", "", entry.accountingDate, entry.sequence, entry.description, entry.sourceReference, entry.debitMinor, entry.creditMinor, entry.runningNaturalMinor)); }
  } else fail("Choose a supported financial report");
  return `${rows.join("\r\n")}\r\n`;
}
