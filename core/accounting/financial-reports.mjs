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

// Direct-method cash flow. Each non-cash line of a journal that touches a cash account
// moved exactly -signed(line) of cash, so attribution is exact (no proportional split) and
// transfers between cash accounts net to nothing. Accounts carry no cash-flow subtype, so
// the section comes from the counter-account's type and name.
// ponytail: name heuristic for loans/working capital; add an account cash-flow subtype if owners need to override it.
const FINANCING_LIABILITY = /loan|borrow|debt|overdraft|mortgage|credit line|director/i;
const OPERATING_ASSET = /receivable|inventory|stock|prepaid|deposit|advance|gst|tax|input/i;
const DEFAULT_CASH = /\b(cash|bank|petty|upi|wallet)\b/i;
const cashSection = (account) => {
  if (account.type === "revenue" || account.type === "expense") return "operating";
  if (account.type === "equity") return "financing";
  if (account.type === "liability") return FINANCING_LIABILITY.test(account.name) ? "financing" : "operating";
  return OPERATING_ASSET.test(account.name) ? "operating" : "investing";
};

// Calendar months touching [from, to], each ending at month end or `to`. Capped so a
// multi-year range still draws a readable chart; the tables keep the full range.
const MAX_MONTHS = 36;
function monthEnds(from, to) {
  const out = []; let [year, month] = from.split("-").map(Number);
  while (out.length < MAX_MONTHS) {
    const key = `${year}-${String(month).padStart(2, "0")}`; if (`${key}-01` > to) break;
    const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
    out.push({ month: key, start: `${key}-01` < from ? from : `${key}-01`, end: last > to ? to : last });
    month += 1; if (month > 12) { month = 1; year += 1; }
  }
  return out.slice(-MAX_MONTHS);
}

// Journals posted as opening balances (taking over books mid-year) set the starting position;
// they are not cash raised or spent in the period, so cash flow counts them as opening cash.
export const OPENING_BALANCES_REFERENCE = "opening-balances";
const isOpening = (entry) => entry.sourceReference === OPENING_BALANCES_REFERENCE;

// Trading businesses read gross profit first: sales less the cost of what was sold
// (cost of goods sold, cost of sales, purchases). Null when no such account has activity.
const COST_OF_SALES = /\b(cost of (goods|sales|revenue)|cogs|purchases?)\b/i;
function grossProfit(revenue, expenses, totalRevenueMinor) {
  const costRows = expenses.filter((row) => COST_OF_SALES.test(row.name)); if (!costRows.length) return { costOfSalesMinor: null, grossProfitMinor: null };
  const costOfSalesMinor = costRows.reduce((sum, row) => add(sum, row.amountMinor), 0);
  return { costOfSalesMinor, grossProfitMinor: add(totalRevenueMinor, -costOfSalesMinor) };
}

function cashFlow(ledger, accounts, from, to, cashAccountIds) {
  const byId = new Map(accounts.map((account) => [account.id, account]));
  const ids = cashAccountIds?.length ? cashAccountIds : accounts.filter((account) => account.type === "asset" && DEFAULT_CASH.test(account.name)).map((account) => account.id);
  for (const id of ids) { const account = byId.get(id); if (!account) fail("Choose cash accounts from your chart of accounts"); if (account.type !== "asset") fail("Cash accounts must be asset accounts"); }
  const cash = new Set(ids); const signed = (line) => line.side === "debit" ? line.amountMinor : -line.amountMinor;
  const balance = (predicate) => ledger.entries.filter(predicate).reduce((sum, entry) => entry.lines.reduce((inner, line) => cash.has(line.accountId) ? add(inner, signed(line)) : inner, sum), 0);
  const rows = new Map();
  for (const entry of ledger.entries) {
    if (entry.accountingDate < from || entry.accountingDate > to || isOpening(entry) || !entry.lines.some((line) => cash.has(line.accountId))) continue;
    for (const line of entry.lines) {
      if (cash.has(line.accountId)) continue;
      const account = byId.get(line.accountId); if (!account) fail("Ledger snapshot refers to an unknown account");
      const row = rows.get(account.id) ?? { ...accountRow(account, 0), section: cashSection(account) }; row.amountMinor = add(row.amountMinor, -signed(line)); rows.set(account.id, row);
    }
  }
  const sections = Object.fromEntries(["operating", "investing", "financing"].map((section) => {
    const items = [...rows.values()].filter((row) => row.section === section && row.amountMinor !== 0).sort((left, right) => left.code.localeCompare(right.code)).map(({ section: _section, ...row }) => row);
    return [section, { items, totalMinor: items.reduce((sum, row) => add(sum, row.amountMinor), 0) }];
  }));
  const openingCashMinor = balance((entry) => entry.accountingDate < from || (isOpening(entry) && entry.accountingDate <= to)); const closingCashMinor = balance((entry) => entry.accountingDate <= to);
  const netChangeMinor = add(add(sections.operating.totalMinor, sections.investing.totalMinor), sections.financing.totalMinor);
  const differenceMinor = add(closingCashMinor, -add(openingCashMinor, netChangeMinor));
  // Month-by-month closing cash for the trend chart (partial first/last months included).
  const months = monthEnds(from, to).map(({ month, end }) => ({ month, closingCashMinor: balance((entry) => entry.accountingDate <= end) }));
  return { from, to, months, cashAccounts: ids.map((id) => accountRow(byId.get(id), 0)).map(({ amountMinor: _amount, ...row }) => row), ...sections, openingCashMinor, netChangeMinor, closingCashMinor, differenceMinor, isReconciled: differenceMinor === 0 };
}

export function buildFinancialReports(input, { from, to, cashAccountIds } = {}) {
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
  const currentEarningsMinor = add(cumulativeRevenueMinor, -cumulativeExpenseMinor);
  const byType = (type, entry) => entry.lines.reduce((sum, line) => { const account = accounts.find((item) => item.id === line.accountId); return account?.type === type ? add(sum, natural(type, line.side === "debit" ? line.amountMinor : 0, line.side === "credit" ? line.amountMinor : 0)) : sum; }, 0);
  const monthly = monthEnds(from, to).map(({ month, start, end }) => { const inMonth = periodEntries.filter((entry) => entry.accountingDate >= start && entry.accountingDate <= end); const revenueMinor = inMonth.reduce((sum, entry) => add(sum, byType("revenue", entry)), 0); const expenseMinor = inMonth.reduce((sum, entry) => add(sum, byType("expense", entry)), 0); return { month, revenueMinor, expenseMinor, netMinor: add(revenueMinor, -expenseMinor) }; }); const totalEquityMinor = add(accountEquityMinor, currentEarningsMinor); const totalLiabilitiesAndEquityMinor = add(totalLiabilitiesMinor, totalEquityMinor); const differenceMinor = add(totalAssetsMinor, -totalLiabilitiesAndEquityMinor);
  return clone({ currency: ledger.functionalCurrency, from, to, cashFlow: cashFlow(ledger, accounts, from, to, cashAccountIds), generalLedger: { from, to, accounts: generalAccounts }, profitAndLoss: { from, to, revenue, expenses, totalRevenueMinor, totalExpenseMinor, netProfitMinor, ...grossProfit(revenue, expenses, totalRevenueMinor), monthly }, balanceSheet: { asOf: to, assets, liabilities, equity, currentEarningsMinor, totalAssetsMinor, totalLiabilitiesMinor, accountEquityMinor, totalEquityMinor, totalLiabilitiesAndEquityMinor, differenceMinor, isBalanced: differenceMinor === 0 } });
}

// Amounts leave as plain decimal numbers in currency units (-326550.00), never quoted or
// prefixed, so spreadsheets can SUM them. The formula guard still applies to text cells.
class CsvNumber { constructor(text) { this.text = text; } }
const currencyDigits = (currency) => { try { return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits; } catch { return 2; } };
export const decimalAmount = (minor, digits) => { const negative = minor < 0; const text = String(Math.abs(minor)).padStart(digits + 1, "0"); const whole = digits ? `${text.slice(0, -digits)}.${text.slice(-digits)}` : text; return new CsvNumber(`${negative ? "-" : ""}${whole}`); };
const csvCell = (value) => {
  if (value instanceof CsvNumber) return value.text;
  let text = String(value ?? ""); if (/^[=+\-@]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};
export const csvRow = (...values) => values.map(csvCell).join(",");

export function financialReportCsv(report, type) {
  if (!report || typeof report !== "object") fail("Financial report is required"); const rows = []; const digits = currencyDigits(report.currency); const m = (minor) => decimalAmount(minor, digits);
  if (type === "profit-and-loss") {
    rows.push(csvRow("Report", "Profit and loss"), csvRow("From", report.from), csvRow("To", report.to), csvRow("Currency", report.currency), "", csvRow("Code", "Account", "Amount"));
    for (const row of report.profitAndLoss.revenue) rows.push(csvRow(row.code, row.name, m(row.amountMinor))); rows.push(csvRow("", "Total revenue", m(report.profitAndLoss.totalRevenueMinor)));
    for (const row of report.profitAndLoss.expenses) rows.push(csvRow(row.code, row.name, m(row.amountMinor))); rows.push(...(report.profitAndLoss.grossProfitMinor == null ? [] : [csvRow("", "Cost of sales", m(report.profitAndLoss.costOfSalesMinor)), csvRow("", "Gross profit", m(report.profitAndLoss.grossProfitMinor))]), csvRow("", "Total expenses", m(report.profitAndLoss.totalExpenseMinor)), csvRow("", "Net profit or loss", m(report.profitAndLoss.netProfitMinor)));
  } else if (type === "balance-sheet") {
    rows.push(csvRow("Report", "Balance sheet"), csvRow("As of", report.to), csvRow("Currency", report.currency), "", csvRow("Section", "Code", "Account", "Amount"));
    for (const [section, values] of [["Asset", report.balanceSheet.assets], ["Liability", report.balanceSheet.liabilities], ["Equity", report.balanceSheet.equity]]) for (const row of values) rows.push(csvRow(section, row.code, row.name, m(row.amountMinor)));
    rows.push(csvRow("Equity", "", "Current earnings", m(report.balanceSheet.currentEarningsMinor)), csvRow("", "", "Total assets", m(report.balanceSheet.totalAssetsMinor)), csvRow("", "", "Total liabilities and equity", m(report.balanceSheet.totalLiabilitiesAndEquityMinor)), csvRow("", "", "Difference", m(report.balanceSheet.differenceMinor)));
  } else if (type === "cash-flow") {
    const flow = report.cashFlow;
    rows.push(csvRow("Report", "Cash flow (direct method)"), csvRow("From", report.from), csvRow("To", report.to), csvRow("Currency", report.currency), csvRow("Cash accounts", flow.cashAccounts.map((account) => `${account.code} ${account.name}`).join("; ")), "", csvRow("Section", "Code", "Account", "Amount"));
    for (const [label, key] of [["Operating", "operating"], ["Investing", "investing"], ["Financing", "financing"]]) { for (const row of flow[key].items) rows.push(csvRow(label, row.code, row.name, m(row.amountMinor))); rows.push(csvRow(label, "", `Net cash from ${key} activities`, m(flow[key].totalMinor))); }
    rows.push(csvRow("", "", "Opening cash", m(flow.openingCashMinor)), csvRow("", "", "Net change in cash", m(flow.netChangeMinor)), csvRow("", "", "Closing cash", m(flow.closingCashMinor)), csvRow("", "", "Difference", m(flow.differenceMinor)));
  } else if (type === "general-ledger") {
    rows.push(csvRow("Report", "General ledger"), csvRow("From", report.from), csvRow("To", report.to), csvRow("Currency", report.currency), "", csvRow("Account code", "Account", "Type", "Opening natural balance", "Period debits", "Period credits", "Closing natural balance", "Date", "Sequence", "Description", "Source reference", "Debit", "Credit", "Running natural balance"));
    for (const account of report.generalLedger.accounts) { if (!account.entries.length && m(account.openingNaturalMinor) === 0) continue; rows.push(csvRow(account.code, account.name, account.type, m(account.openingNaturalMinor), m(account.periodDebitMinor), m(account.periodCreditMinor), m(account.closingNaturalMinor))); for (const entry of account.entries) rows.push(csvRow(account.code, account.name, account.type, "", "", "", "", entry.accountingDate, entry.sequence, entry.description, entry.sourceReference, m(entry.debitMinor), m(entry.creditMinor), m(entry.runningNaturalMinor))); }
  } else fail("Choose a supported financial report");
  return `${rows.join("\r\n")}\r\n`;
}
