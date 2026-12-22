// Practical starter chart used by Accounting and by the one-click setup on Invoices.
const STARTER_ACCOUNTS = [
  { code: "1000", name: "Cash", type: "asset" }, { code: "1100", name: "Accounts receivable", type: "asset" },
  { code: "2000", name: "Accounts payable", type: "liability" }, { code: "3000", name: "Owner equity", type: "equity" },
  { code: "4000", name: "Sales", type: "revenue" }, { code: "5000", name: "Cost of goods sold", type: "expense" },
  { code: "6000", name: "Operating expenses", type: "expense" },
];
// Indian businesses need a bank, GST input credit and separate GST payable accounts for Create Bill; without them every
// tax box in billing setup could only offer "Accounts payable".
const INDIA_GST_ACCOUNTS = [
  { code: "1010", name: "Bank", type: "asset" }, { code: "1200", name: "GST input credit", type: "asset" },
  { code: "2200", name: "Loans", type: "liability" },
  { code: "6100", name: "Rent", type: "expense" }, { code: "6200", name: "Salaries and wages", type: "expense" },
  { code: "2100", name: "CGST payable", type: "liability" }, { code: "2110", name: "SGST payable", type: "liability" },
  { code: "2120", name: "IGST payable", type: "liability" }, { code: "2130", name: "GST cess payable", type: "liability" },
];
export const starterAccounts = (currency) => currency === "INR" ? [...STARTER_ACCOUNTS, ...INDIA_GST_ACCOUNTS] : STARTER_ACCOUNTS;
