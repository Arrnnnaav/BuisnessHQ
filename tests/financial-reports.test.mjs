import assert from "node:assert/strict";
import test from "node:test";
import { buildFinancialReports, financialReportCsv } from "../core/accounting/financial-reports.mjs";

const accounts = [
  { id: "cash", code: "1000", name: "Cash", type: "asset", isActive: true },
  { id: "ar", code: "1100", name: "Accounts receivable", type: "asset", isActive: true },
  { id: "ap", code: "2000", name: "Accounts payable", type: "liability", isActive: true },
  { id: "equity", code: "3000", name: "Owner equity", type: "equity", isActive: true },
  { id: "sales", code: "4000", name: "Sales", type: "revenue", isActive: true },
  { id: "expense", code: "6000", name: "=Operating expense", type: "expense", isActive: true },
];
const entry = (id, sequence, accountingDate, description, lines, extra = {}) => ({ id, sequence, accountingDate, description, sourceReference: `test:${id}`, totalMinor: lines.filter((line) => line.side === "debit").reduce((sum, line) => sum + line.amountMinor, 0), lines: lines.map((line, index) => ({ lineNumber: index + 1, ...line })), ...extra });
const ledger = {
  functionalCurrency: "INR",
  accounts,
  periods: [],
  integrity: { valid: true },
  entries: [
    entry("capital", 1, "2025-12-31", "Opening capital", [{ accountId: "cash", side: "debit", amountMinor: 100000 }, { accountId: "equity", side: "credit", amountMinor: 100000 }]),
    entry("sale", 2, "2026-01-10", "Customer invoice", [{ accountId: "ar", side: "debit", amountMinor: 50000 }, { accountId: "sales", side: "credit", amountMinor: 50000 }]),
    entry("expense-1", 3, "2026-02-01", "Incorrect expense", [{ accountId: "expense", side: "debit", amountMinor: 20000 }, { accountId: "cash", side: "credit", amountMinor: 20000 }]),
    entry("expense-1-reversal", 4, "2026-02-02", "Reversal: incorrect expense", [{ accountId: "expense", side: "credit", amountMinor: 20000 }, { accountId: "cash", side: "debit", amountMinor: 20000 }], { reversalOf: "expense-1" }),
    entry("expense-2", 5, "2026-03-01", "Rent", [{ accountId: "expense", side: "debit", amountMinor: 10000 }, { accountId: "cash", side: "credit", amountMinor: 10000 }]),
  ],
};

test("builds P&L and general ledger using inclusive dates and natural balances", () => {
  const report = buildFinancialReports(ledger, { from: "2026-01-01", to: "2026-03-31" });
  assert.equal(report.currency, "INR");
  assert.equal(report.profitAndLoss.totalRevenueMinor, 50000); assert.equal(report.profitAndLoss.totalExpenseMinor, 10000); assert.equal(report.profitAndLoss.netProfitMinor, 40000);
  const cash = report.generalLedger.accounts.find((account) => account.id === "cash");
  assert.equal(cash.openingNaturalMinor, 100000); assert.equal(cash.periodDebitMinor, 20000); assert.equal(cash.periodCreditMinor, 30000); assert.equal(cash.closingNaturalMinor, 90000); assert.equal(cash.entries.length, 3);
  const expense = report.generalLedger.accounts.find((account) => account.id === "expense");
  assert.equal(expense.periodDebitMinor, 30000); assert.equal(expense.periodCreditMinor, 20000); assert.equal(expense.closingNaturalMinor, 10000);
});

test("builds a balanced balance sheet with current earnings", () => {
  const report = buildFinancialReports(ledger, { from: "2026-01-01", to: "2026-03-31" });
  assert.equal(report.balanceSheet.totalAssetsMinor, 140000); assert.equal(report.balanceSheet.totalLiabilitiesMinor, 0);
  assert.equal(report.balanceSheet.accountEquityMinor, 100000); assert.equal(report.balanceSheet.currentEarningsMinor, 40000);
  assert.equal(report.balanceSheet.totalLiabilitiesAndEquityMinor, 140000); assert.equal(report.balanceSheet.differenceMinor, 0); assert.equal(report.balanceSheet.isBalanced, true);
});

test("uses cumulative earnings for an as-of balance sheet even when P&L starts later", () => {
  const report = buildFinancialReports(ledger, { from: "2026-03-01", to: "2026-03-31" });
  assert.equal(report.profitAndLoss.netProfitMinor, -10000);
  assert.equal(report.balanceSheet.currentEarningsMinor, 40000); assert.equal(report.balanceSheet.isBalanced, true);
});

test("exports deterministic formula-safe CSV", () => {
  const report = buildFinancialReports(ledger, { from: "2026-01-01", to: "2026-03-31" });
  const csv = financialReportCsv(report, "profit-and-loss");
  assert.match(csv, /^Report,Profit and loss/m); assert.match(csv, /6000,'=Operating expense,100\.00\r/); assert.doesNotMatch(csv, /\n6000,=Operating expense/);
  assert.equal(financialReportCsv(report, "balance-sheet").includes("Current earnings,400.00"), true);
  assert.equal(financialReportCsv(report, "general-ledger").includes("Opening natural balance"), true);
  // Amounts are plain numbers in currency units: negatives are not quoted or prefixed with ' (Excel would read text).
  const negative = financialReportCsv({ ...report, profitAndLoss: { ...report.profitAndLoss, netProfitMinor: -32655000 } }, "profit-and-loss");
  assert.match(negative, /Net profit or loss,-326550\.00\r/);
});

test("rejects invalid periods and unverified ledger snapshots", () => {
  assert.throws(() => buildFinancialReports(ledger, { from: "2026-04-01", to: "2026-03-31" }), /start/i);
  assert.throws(() => buildFinancialReports({ ...ledger, integrity: { valid: false } }, { from: "2026-01-01", to: "2026-03-31" }), /integrity/i);
  assert.throws(() => buildFinancialReports(null, { from: "2026-01-01", to: "2026-03-31" }), /initialize/i);
});

test("builds a reconciled direct-method cash flow with exact attribution", () => {
  const extra = [
    { id: "loan", code: "2500", name: "Bank loan", type: "liability", isActive: true },
    { id: "equip", code: "1500", name: "Equipment", type: "asset", isActive: true },
    { id: "bank", code: "1010", name: "HDFC Bank", type: "asset", isActive: true },
  ];
  const flowLedger = { ...ledger, accounts: [...accounts, ...extra], entries: [...ledger.entries,
    entry("collect", 6, "2026-03-05", "Customer pays", [{ accountId: "bank", side: "debit", amountMinor: 50000 }, { accountId: "ar", side: "credit", amountMinor: 50000 }]),
    entry("borrow", 7, "2026-03-06", "Loan received", [{ accountId: "bank", side: "debit", amountMinor: 30000 }, { accountId: "loan", side: "credit", amountMinor: 30000 }]),
    entry("buy", 8, "2026-03-07", "Laptop, part on cash", [{ accountId: "equip", side: "debit", amountMinor: 25000 }, { accountId: "cash", side: "credit", amountMinor: 5000 }, { accountId: "bank", side: "credit", amountMinor: 20000 }]),
    entry("transfer", 9, "2026-03-08", "Cash deposited", [{ accountId: "bank", side: "debit", amountMinor: 1000 }, { accountId: "cash", side: "credit", amountMinor: 1000 }]),
  ] };
  const flow = buildFinancialReports(flowLedger, { from: "2026-01-01", to: "2026-03-31" }).cashFlow;
  assert.deepEqual(flow.cashAccounts.map((account) => account.id), ["cash", "bank"]); // name-matched, chart order
  assert.equal(flow.operating.totalMinor, 40000); // +50000 collected, -10000 rent (reversed expense nets to zero)
  assert.equal(flow.operating.items.find((row) => row.id === "expense").amountMinor, -10000);
  assert.equal(flow.investing.totalMinor, -25000); assert.equal(flow.financing.totalMinor, 30000);
  assert.equal(flow.openingCashMinor, 100000); assert.equal(flow.netChangeMinor, 45000); assert.equal(flow.closingCashMinor, 145000); assert.equal(flow.isReconciled, true);
  const explicit = buildFinancialReports(flowLedger, { from: "2026-01-01", to: "2026-03-31", cashAccountIds: ["bank"] }).cashFlow;
  assert.equal(explicit.closingCashMinor, 61000); assert.equal(explicit.isReconciled, true);
  assert.throws(() => buildFinancialReports(flowLedger, { from: "2026-01-01", to: "2026-03-31", cashAccountIds: ["sales"] }), /asset accounts/);
  const csv = financialReportCsv(buildFinancialReports(flowLedger, { from: "2026-01-01", to: "2026-03-31" }), "cash-flow");
  assert.match(csv, /Net cash from financing activities,300\.00/); assert.match(csv, /Difference,0\.00/);
});

test("splits profit and cash into calendar months for trend charts", () => {
  assert.equal(buildFinancialReports(ledger, { from: "2026-01-15", to: "2026-03-31" }).profitAndLoss.monthly[0].revenueMinor, 0, "partial first month starts at the report start");
  const report = buildFinancialReports(ledger, { from: "2026-01-01", to: "2026-03-31" });
  assert.deepEqual(report.profitAndLoss.monthly.map((row) => row.month), ["2026-01", "2026-02", "2026-03"]);
  assert.deepEqual(report.profitAndLoss.monthly.map((row) => [row.revenueMinor, row.expenseMinor, row.netMinor]), [[50000, 0, 50000], [0, 0, 0], [0, 10000, -10000]]); // Feb expense reversed in Feb
  assert.equal(report.profitAndLoss.monthly.reduce((sum, row) => sum + row.netMinor, 0), report.profitAndLoss.netProfitMinor);
  assert.deepEqual(report.cashFlow.months.map((row) => row.closingCashMinor), [100000, 100000, 90000]);
  assert.equal(report.cashFlow.months.at(-1).closingCashMinor, report.cashFlow.closingCashMinor);
  assert.equal(buildFinancialReports(ledger, { from: "2020-01-01", to: "2026-03-31" }).profitAndLoss.monthly.length, 36);
});

test("cash flow counts opening-balance journals as opening cash, not financing", () => {
  const openingLedger = { ...ledger, entries: [...ledger.entries,
    entry("takeover", 20, "2026-02-01", "Opening balances as at 1 Feb", [{ accountId: "cash", side: "debit", amountMinor: 70000 }, { accountId: "equity", side: "credit", amountMinor: 70000 }], { sourceReference: "opening-balances" }),
  ] };
  const before = buildFinancialReports(ledger, { from: "2026-01-01", to: "2026-03-31" }).cashFlow;
  const flow = buildFinancialReports(openingLedger, { from: "2026-01-01", to: "2026-03-31" }).cashFlow;
  assert.equal(flow.openingCashMinor, before.openingCashMinor + 70000);
  assert.equal(flow.financing.totalMinor, before.financing.totalMinor, "opening balances are not financing");
  assert.equal(flow.closingCashMinor, before.closingCashMinor + 70000); assert.equal(flow.isReconciled, true);
});

test("profit and loss shows gross profit when cost of sales or purchases accounts have activity", () => {
  const withPurchases = { ...ledger, accounts: [...ledger.accounts, { id: "purchases", code: "5100", name: "Purchases", type: "expense", isActive: true }], entries: [...ledger.entries,
    entry("buy-stock", 30, "2026-02-10", "Stock bought", [{ accountId: "purchases", side: "debit", amountMinor: 12000 }, { accountId: "cash", side: "credit", amountMinor: 12000 }])] };
  const pnl = buildFinancialReports(withPurchases, { from: "2026-01-01", to: "2026-03-31" }).profitAndLoss;
  assert.equal(pnl.costOfSalesMinor, 12000); assert.equal(pnl.grossProfitMinor, pnl.totalRevenueMinor - 12000);
  assert.match(financialReportCsv(buildFinancialReports(withPurchases, { from: "2026-01-01", to: "2026-03-31" }), "profit-and-loss"), /Gross profit,/);
  assert.equal(buildFinancialReports(ledger, { from: "2026-01-01", to: "2026-03-31" }).profitAndLoss.grossProfitMinor, null, "no cost-of-sales accounts, no gross profit line");
});
