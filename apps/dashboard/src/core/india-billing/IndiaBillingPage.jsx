import { useCallback, useEffect, useState } from "react";
import { localDate } from "../local-date.js";
import { GST_STATES } from "./gst-states.js";
// Same calculator the server runs when the bill is issued, so the preview cannot disagree.
import { calculateIndiaBill } from "../../../../../core/accounting/india-bill-calculator.mjs";
import { Link } from "react-router-dom";
import { api } from "../../services/api.js";
import {
  formatAccountingMoney as money,
  parseAccountingAmount,
} from "../accounting/accounting-money.js";
import { RecurringPanel } from "../accounting/RecurringPanel.jsx";

const today = () => localDate();
const blankLine = () => ({
  description: "",
  hsnSac: "",
  quantity: 1,
  unitPrice: "",
  discount: "0",
  gstRate: "18",
});
const formLines = (lines) =>
  lines.map((line) => ({
    description: line.description,
    hsnSac: line.hsnSac,
    quantity: line.quantity,
    unitPrice: String(line.unitMinor / 100),
    discount: String(line.discountMinor / 100),
    gstRate: String(line.gstRateBasisPoints / 100),
  }));
const customerLabels = { name: "Customer name", address: "Customer address", gstin: "Customer GSTIN (if registered)", stateCode: "Customer state code (2 digits)" };
const accountFields = [
  ["settlementAccountId", "Cash / settlement", "asset"],
  ["receivableAccountId", "Accounts receivable", "asset"],
  ["revenueAccountId", "Sales revenue", "revenue"],
  ["cgstAccountId", "CGST payable", "liability"],
  ["sgstAccountId", "SGST payable", "liability"],
  ["igstAccountId", "IGST payable", "liability"],
  ["cessAccountId", "Cess payable", "liability"],
];

export function IndiaBillingPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState("");
  const [config, setConfig] = useState({
    supplier: {
      legalName: "",
      address: "",
      gstin: "",
      stateCode: "",
      phone: "",
      email: "",
    },
    accounts: {},
  });
  const [bill, setBill] = useState({
    mode: "gst_tax_invoice",
    reverseCharge: false,
    issueDate: today(),
    placeOfSupplyStateCode: "",
    settlement: "cash",
    dueDate: localDate(30),
    customer: { name: "", address: "", gstin: "", stateCode: "" },
    notes: "",
    lines: [blankLine()],
  });
  const [templateName, setTemplateName] = useState("");
  // Payment against a credit sale: which sale, and the payment being typed.
  const [paying, setPaying] = useState(null);
  const [payment, setPayment] = useState({ accountingDate: today(), amount: "", method: "cash", externalReference: "" });
  const [templateId, setTemplateId] = useState(null);
  const [repeating, setRepeating] = useState(null); // the monthly repeat being checked in the form
  const load = useCallback(async () => {
    setError("");
    try {
      const [settings, templates, sales, accounts, profile] = await Promise.all([
        api.indiaBillingSettings(),
        api.indiaBillTemplates(),
        api.indiaSales(),
        api.accountingAccounts({ includeInactive: false }),
        api.profile().catch(() => null),
      ]);
      setData({ settings, templates, sales: sales.data, accounts });
      if (!settings) {
        // First setup: pre-select accounts whose names match each box (the INR starter
        // accounts include CGST/SGST/IGST/cess payable). The owner can still change them.
        const pick = (type, pattern) => accounts.find((item) => item.type === type && pattern.test(item.name))?.id;
        const guesses = { settlementAccountId: pick("asset", /\bcash\b/i), receivableAccountId: pick("asset", /receivable/i), revenueAccountId: pick("revenue", /sales|revenue/i), cgstAccountId: pick("liability", /\bcgst\b/i), sgstAccountId: pick("liability", /\bsgst\b/i), igstAccountId: pick("liability", /\bigst\b/i), cessAccountId: pick("liability", /\bcess\b/i) };
        // Seller details start from Business Profile (one place for name, address and GSTIN).
        const gstin = String(profile?.gstin ?? "").trim().toUpperCase();
        const address = [profile?.address, profile?.city, profile?.state, profile?.postalCode].filter(Boolean).join(", ");
        setConfig((current) => ({ ...current, supplier: { ...current.supplier, legalName: current.supplier.legalName || profile?.legalName || profile?.businessName || "", address: current.supplier.address || address, gstin: current.supplier.gstin || gstin, stateCode: current.supplier.stateCode || (/^\d{2}/.test(gstin) ? gstin.slice(0, 2) : ""), phone: current.supplier.phone || profile?.phone || "", email: current.supplier.email || profile?.email || "" }, accounts: Object.fromEntries(Object.entries(guesses).filter(([, id]) => id)) }));
      }
      if (settings) {
        setConfig(settings);
        setBill((current) => ({
          ...current,
          placeOfSupplyStateCode:
            current.placeOfSupplyStateCode || settings.supplier.stateCode,
        }));
      }
    } catch (cause) {
      setError(cause.message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  const run = async (name, operation, message) => {
    setBusy(name);
    setError("");
    setNotice("");
    try {
      const result = await operation();
      setNotice(message);
      await load();
      return result;
    } catch (cause) {
      setError(cause.message);
      return null;
    } finally {
      setBusy("");
    }
  };
  const normalizedLines = () =>
    bill.lines.map((line) => ({
      description: line.description,
      hsnSac: bill.mode === "gst_tax_invoice" ? line.hsnSac : "",
      quantity: Number(line.quantity),
      unitMinor: parseAccountingAmount(line.unitPrice, "INR"),
      discountMinor: /^0+(?:\.0{1,2})?$/.test(line.discount.trim())
        ? 0
        : parseAccountingAmount(line.discount, "INR"),
      gstRateBasisPoints:
        bill.mode === "gst_tax_invoice"
          ? Math.round(Number(line.gstRate) * 100)
          : 0,
    }));
  const saveConfig = (event) => {
    event.preventDefault();
    run(
      "config",
      () => api.configureIndiaBilling(config),
      "Billing setup saved.",
    );
  };
  const issue = async (event) => {
    event.preventDefault();
    let lines;
    try {
      lines = normalizedLines();
    } catch (cause) {
      setError(cause.message);
      return;
    }
    const result = await run(
      "issue",
      () =>
        api.issueIndiaSale({
          ...bill,
          dueDate: bill.settlement === "credit" ? bill.dueDate : undefined,
          lines,
          idempotencyKey: repeating?.key ?? `bill:${crypto.randomUUID()}`,
        }),
      "Bill issued and recorded as a sale.",
    );
    if (result) clearBill();
  };
  const clearBill = () => {
    if (repeating) setBill((current) => ({ ...current, issueDate: today(), dueDate: localDate(30) }));
    setRepeating(null);
    setBill((current) => ({
      ...current,
      customer: { name: "", address: "", gstin: "", stateCode: "" },
      notes: "",
      lines: [blankLine()],
    }));
  };
  const reviewRepeat = (item) => {
    setRepeating(item);
    setError("");
    setNotice("");
    setBill((current) => ({
      ...current,
      mode: item.draft.mode,
      reverseCharge: item.draft.reverseCharge,
      placeOfSupplyStateCode: item.draft.placeOfSupplyStateCode ?? current.placeOfSupplyStateCode,
      settlement: item.draft.settlement,
      issueDate: item.issueDate,
      dueDate: item.dueDate,
      customer: item.draft.customer,
      notes: item.draft.notes,
      lines: formLines(item.draft.lines),
    }));
    requestAnimationFrame(() => document.getElementById("new-bill")?.scrollIntoView());
  };
  const recordPayment = async (event) => {
    event.preventDefault();
    let amountMinor;
    try { amountMinor = parseAccountingAmount(payment.amount, "INR"); } catch (cause) { setError(cause.message); return; }
    const result = await run("payment", () => api.recordIndiaSalePayment(paying.id, { ...payment, amountMinor, idempotencyKey: `bill-payment:${crypto.randomUUID()}` }), "Payment recorded.");
    if (result) setPaying(null);
  };
  const saveTemplate = async () => {
    let lines;
    try {
      lines = normalizedLines();
    } catch (cause) {
      setError(cause.message);
      return;
    }
    const payload = {
      name: templateName,
      mode: bill.mode,
      reverseCharge: bill.reverseCharge,
      notes: bill.notes,
      lines,
      supplierStateCode: config.supplier.stateCode,
      placeOfSupplyStateCode: bill.placeOfSupplyStateCode,
    };
    const result = await run(
      "template",
      () =>
        templateId
          ? api.updateIndiaBillTemplate(templateId, payload)
          : api.saveIndiaBillTemplate(payload),
      templateId ? "Bill template updated." : "Bill template saved.",
    );
    if (result) {
      setTemplateName("");
      setTemplateId(null);
    }
  };
  const useTemplate = (template) => {
    setTemplateName(template.name);
    setTemplateId(template.id);
    setBill((current) => ({
      ...current,
      mode: template.mode,
      reverseCharge: template.reverseCharge === true,
      notes: template.notes,
      lines: formLines(template.lines),
    }));
  };
  const deleteTemplate = (template) => {
    if (window.confirm(`Delete bill template “${template.name}”?`))
      run(
        "template",
        () => api.deleteIndiaBillTemplate(template.id),
        "Bill template deleted.",
      );
  };
  const print = async (sale) => {
    try {
      const html = await api.printableIndiaSale(sale.id);
      const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
      const opened = window.open(url, "_blank");
      if (opened) opened.opener = null;
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    } catch (cause) {
      setError(cause.message);
    }
  };
  if (!data)
    return (
      <div className="empty-state" role={error ? "alert" : "status"}>
        <h2>{error ? "Billing is unavailable" : "Loading billing…"}</h2>
        <p>{error || "Reading templates and recorded sales."}</p>
      </div>
    );
  return (
    <section className="billing-page">
      <datalist id="gst-states">{GST_STATES.map(([code, name]) => <option key={code} value={code}>{name}</option>)}</datalist>
      <header className="page-heading">
        <div>
          <p className="eyebrow">India sales</p>
          <h1>Create bill</h1>
          <p className="page-blurb">
            Reuse templates, issue GST or non-GST bills, print them and record
            every issued bill in the ledger and sales history.
          </p>
        </div>
        <Link className="btn" to="/accounting">
          Open ledger
        </Link>
      </header>
      {error ? (
        <p className="auth-error" role="alert">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="notice" role="status">
          {notice}
        </p>
      ) : null}
      {!data.settings ? (
        <section className="accounting-panel">
          <h2>Set up billing</h2>
          <p className="muted">
            Enter the legal supplier details shown on bills and map the ledger
            accounts once.
          </p>
          <form className="billing-setup" onSubmit={saveConfig}>
            {Object.entries(config.supplier).map(([key, value]) => (
              <label key={key}>
                {
                  {
                    legalName: "Legal / trade name",
                    address: "Address",
                    gstin: "GSTIN (optional)",
                    stateCode: "Your state code (2 digits, e.g. 27 Maharashtra)",
                    phone: "Phone",
                    email: "Email",
                  }[key]
                }
                <input
                  list={key === "stateCode" ? "gst-states" : undefined}
                  required={["legalName", "address", "stateCode"].includes(key)}
                  maxLength={key === "gstin" ? 15 : 500}
                  value={value}
                  onChange={(event) =>
                    setConfig({
                      ...config,
                      supplier: {
                        ...config.supplier,
                        [key]: event.target.value,
                      },
                    })
                  }
                />
              </label>
            ))}
            {accountFields.map(([key, label, type]) => (
              <label key={key}>
                {label}
                <select
                  required
                  value={config.accounts[key] ?? ""}
                  onChange={(event) =>
                    setConfig({
                      ...config,
                      accounts: {
                        ...config.accounts,
                        [key]: event.target.value,
                      },
                    })
                  }
                >
                  <option value="">Choose account</option>
                  {data.accounts
                    .filter((account) => account.type === type)
                    .map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.code} · {account.name}
                      </option>
                    ))}
                </select>
              </label>
            ))}
            <button className="btn btn-primary" disabled={Boolean(busy)}>
              Save billing setup
            </button>
          </form>
        </section>
      ) : (
        <>
          <section className="accounting-panel">
            <div className="billing-template-bar">
              <div>
                <h2>Bill templates</h2>
                <p className="muted">
                  Load, update or delete reusable line-item templates.
                </p>
              </div>
              <div>
                <input
                  aria-label="Template name"
                  placeholder="Template name"
                  value={templateName}
                  onChange={(event) => setTemplateName(event.target.value)}
                />
                <button
                  className="btn"
                  disabled={!templateName || Boolean(busy)}
                  onClick={saveTemplate}
                >
                  {templateId ? "Update selected" : "Save current"}
                </button>
              </div>
            </div>
            <div className="billing-template-list">
              {data.templates.map((template) => (
                <span key={template.id}>
                  <button className="btn" onClick={() => useTemplate(template)}>
                    {template.name}
                  </button>
                  <button
                    className="btn btn-quiet"
                    aria-label={`Delete ${template.name}`}
                    onClick={() => deleteTemplate(template)}
                  >
                    Delete
                  </button>
                </span>
              ))}
              {!data.templates.length ? (
                <span className="muted">No saved templates yet.</span>
              ) : null}
            </div>
          </section>
          <RecurringPanel kind="sale" version={data} disabled={Boolean(busy)} onReview={reviewRepeat} />
          <form className="accounting-panel billing-form" onSubmit={issue}>
            <h2 id="new-bill">New bill</h2>
            {repeating ? (
              <p className="notice" role="status">
                Checking {repeating.label}. Change anything that is different, then issue it.{" "}
                <button type="button" className="link-btn" onClick={clearBill}>Cancel</button>
              </p>
            ) : null}
            <div className="billing-fields">
              <label>
                Document type
                <select
                  value={bill.mode}
                  onChange={(event) =>
                    setBill({
                      ...bill,
                      mode: event.target.value,
                      reverseCharge:
                        event.target.value === "gst_tax_invoice"
                          ? bill.reverseCharge
                          : false,
                    })
                  }
                >
                  <option value="gst_tax_invoice">GST tax invoice</option>
                  <option value="bill_of_supply">Bill of supply</option>
                  <option value="non_gst_invoice">Non-GST invoice</option>
                </select>
              </label>
              <label>
                <input
                  type="checkbox"
                  disabled={bill.mode !== "gst_tax_invoice"}
                  checked={bill.reverseCharge}
                  onChange={(event) =>
                    setBill({ ...bill, reverseCharge: event.target.checked })
                  }
                />
                Reverse charge (recipient pays GST)
              </label>
              <label>
                Issue date
                <input
                  type="date"
                  required
                  value={bill.issueDate}
                  onChange={(event) =>
                    setBill({ ...bill, issueDate: event.target.value })
                  }
                />
              </label>
              <label>
                Settlement
                <select
                  value={bill.settlement}
                  onChange={(event) =>
                    setBill({ ...bill, settlement: event.target.value })
                  }
                >
                  <option value="cash">Cash / bank received</option>
                  <option value="external">External payment</option>
                  <option value="credit">Credit sale</option>
                </select>
              </label>
              {bill.settlement === "credit" ? (
                <label>
                  Payment due by
                  <input
                    type="date"
                    required
                    min={bill.issueDate}
                    value={bill.dueDate}
                    onChange={(event) => setBill({ ...bill, dueDate: event.target.value })}
                  />
                </label>
              ) : null}
              <label>
                Place of supply (state code where the customer is)
                <input
                  list="gst-states"
                  required={bill.mode === "gst_tax_invoice"}
                  maxLength="2"
                  value={bill.placeOfSupplyStateCode}
                  onChange={(event) =>
                    setBill({
                      ...bill,
                      placeOfSupplyStateCode: event.target.value,
                    })
                  }
                />
              </label>
              {Object.entries(bill.customer).map(([key, value]) => (
                <label key={key}>
                  {customerLabels[key]}
                  <input
                    list={key === "stateCode" ? "gst-states" : undefined}
                    required={key === "name"}
                    maxLength="500"
                    value={value}
                    onChange={(event) =>
                      setBill({
                        ...bill,
                        customer: {
                          ...bill.customer,
                          [key]: event.target.value,
                        },
                      })
                    }
                  />
                </label>
              ))}
            </div>
            <div className="billing-lines">
              <div className="billing-line-head">
                <h3>Items</h3>
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    setBill({ ...bill, lines: [...bill.lines, blankLine()] })
                  }
                >
                  Add line
                </button>
              </div>
              {bill.lines.map((line, index) => (
                <fieldset key={index}>
                  <legend>Item {index + 1}</legend>
                  {[
                    ["description", "Description"],
                    ["hsnSac", "HSN/SAC code (ask your CA if unsure)"],
                    ["quantity", "Quantity"],
                    ["unitPrice", "Unit price ₹"],
                    ["discount", "Discount ₹"],
                    ["gstRate", "GST %"],
                  ].map(([key, label]) => (
                    <label key={key}>
                      {label}
                      <input
                        required={
                          key === "description" ||
                          key === "quantity" ||
                          key === "unitPrice" ||
                          (key === "hsnSac" && bill.mode === "gst_tax_invoice")
                        }
                        inputMode={
                          [
                            "quantity",
                            "unitPrice",
                            "discount",
                            "gstRate",
                          ].includes(key)
                            ? "decimal"
                            : undefined
                        }
                        value={line[key]}
                        onChange={(event) => {
                          const lines = [...bill.lines];
                          lines[index] = { ...line, [key]: event.target.value };
                          setBill({ ...bill, lines });
                        }}
                      />
                    </label>
                  ))}
                  {bill.lines.length > 1 ? (
                    <button
                      type="button"
                      className="btn btn-quiet"
                      onClick={() =>
                        setBill({
                          ...bill,
                          lines: bill.lines.filter((_, item) => item !== index),
                        })
                      }
                    >
                      Remove
                    </button>
                  ) : null}
                </fieldset>
              ))}
            </div>
            <label>
              Notes
              <textarea
                maxLength="2000"
                value={bill.notes}
                onChange={(event) =>
                  setBill({ ...bill, notes: event.target.value })
                }
              />
            </label>
            {(() => {
              let preview = null;
              try { preview = calculateIndiaBill({ ...bill, lines: normalizedLines(), supplierStateCode: config.supplier.stateCode }).totals; } catch { preview = null; }
              return preview ? (
                <div className="billing-preview" role="status" aria-label="Bill totals before issuing">
                  <span>Taxable {money(preview.taxableMinor, "INR")}</span>
                  {preview.cgstMinor ? <span>CGST {money(preview.cgstMinor, "INR")}</span> : null}
                  {preview.sgstMinor ? <span>SGST {money(preview.sgstMinor, "INR")}</span> : null}
                  {preview.igstMinor ? <span>IGST {money(preview.igstMinor, "INR")}</span> : null}
                  {preview.cessMinor ? <span>Cess {money(preview.cessMinor, "INR")}</span> : null}
                  <strong>Total {money(preview.totalMinor, "INR")}</strong>
                  <small className="muted">Check these before issuing: an issued bill cannot be changed.</small>
                </div>
              ) : <p className="muted">Fill in the items to see the tax and total before issuing.</p>;
            })()}
            <button className="btn btn-primary" disabled={Boolean(busy)}>
              {busy === "issue" ? "Issuing…" : "Issue and record sale"}
            </button>
          </form>
        </>
      )}
      {paying ? (
        <form className="accounting-panel receivables-form" onSubmit={recordPayment}>
          <h2>Record payment for {paying.number} · {paying.customerSnapshot.name}</h2>
          <p className="muted">Still owed: {money(paying.outstandingMinor ?? 0, "INR")}</p>
          <label>Date<input type="date" required min={paying.issueDate} value={payment.accountingDate} onChange={(event) => setPayment({ ...payment, accountingDate: event.target.value })} /></label>
          <label>Amount (INR)<input required inputMode="decimal" value={payment.amount} onChange={(event) => setPayment({ ...payment, amount: event.target.value })} /></label>
          <label>Method<select value={payment.method} onChange={(event) => setPayment({ ...payment, method: event.target.value })}><option value="cash">Cash</option><option value="bank">Bank / UPI</option><option value="external">Other</option></select></label>
          <label>Reference{payment.method === "cash" ? " (optional)" : ""}<input required={payment.method !== "cash"} maxLength="200" value={payment.externalReference} onChange={(event) => setPayment({ ...payment, externalReference: event.target.value })} /></label>
          <div className="brain-form-actions"><button className="btn btn-primary" disabled={Boolean(busy)}>{busy === "payment" ? "Saving…" : "Save payment"}</button><button type="button" className="btn" onClick={() => setPaying(null)}>Cancel</button></div>
        </form>
      ) : null}
      <section className="accounting-panel">
        <h2>Sales history</h2>
        {data.sales.length ? (
          <div className="accounting-table-wrap">
            <table className="billing-sales">
              <thead>
                <tr>
                  <th>Bill</th>
                  <th>Date</th>
                  <th>Customer</th>
                  <th>Status</th>
                  <th>Total</th>
                  <th>Still owed</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {data.sales.map((sale) => (
                  <tr key={sale.id}>
                    <td>{sale.number}</td>
                    <td>{sale.issueDate}</td>
                    <td>{sale.customerSnapshot.name}</td>
                    <td>{sale.status}</td>
                    <td>{money(sale.totals.totalMinor, "INR")}</td>
                    <td>{sale.settlement === "credit" ? `${money(sale.outstandingMinor ?? 0, "INR")}${sale.outstandingMinor > 0 ? ` · due ${sale.dueDate}` : ""}` : "Paid"}</td>
                    <td>
                      {sale.settlement === "credit" && sale.status === "issued" && sale.outstandingMinor > 0 ? (
                        <button
                          className="btn btn-quiet"
                          aria-label={`Record payment for ${sale.number}`}
                          onClick={() => { setPaying(sale); setPayment({ accountingDate: today(), amount: "", method: "cash", externalReference: "" }); }}
                        >
                          Record payment
                        </button>
                      ) : null}
                      <button
                        className="btn btn-quiet"
                        disabled={sale.status !== "issued"}
                        onClick={() => print(sale)}
                      >
                        Print
                      </button>
                      <button
                        className="btn btn-quiet"
                        disabled={sale.status !== "issued" || Boolean(busy)}
                        aria-label={`Repeat ${sale.number} every month`}
                        onClick={() => run("repeat", () => api.repeatMonthly("sale", sale.id), "This bill will be prepared every month for you to check.")}
                      >
                        Repeat monthly
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty-state">
            <h3>No recorded sales</h3>
            <p>Issued bills will appear here.</p>
          </div>
        )}
      </section>
    </section>
  );
}
