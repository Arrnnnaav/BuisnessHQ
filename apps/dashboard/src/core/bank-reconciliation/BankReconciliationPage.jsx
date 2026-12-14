import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../../services/api.js";
import { formatAccountingMoney as money, parseAccountingAmount } from "../accounting/accounting-money.js";

// Bank reconciliation (SPEC-bank-reconciliation.md). Suggestions are shown, never applied:
// every match and every "record in books" is the owner's click.

// Balances can be zero or negative (an overdraft), unlike invoice amounts.
const signedMinor = (value, currency) => {
  const text = String(value).trim();
  if (/^-?0*(\.0*)?$/.test(text)) return 0;
  return text.startsWith("-") ? -parseAccountingAmount(text.slice(1), currency) : parseAccountingAmount(text, currency);
};
const emptyImport = { bankAccountId: "", name: "", opening: "", closing: "", dateFormat: "DMY", file: null };

function LineAction({ line, suggestion, statementOpen, accounts, currency, busy, onMatch, onUnmatch, onCandidates, onGroupCandidates, onMatchGroup, onAdjust }) {
  const [picked, setPicked] = useState([]);
  const [mode, setMode] = useState(null); const [candidates, setCandidates] = useState(null); const [counter, setCounter] = useState(""); const [note, setNote] = useState("");
  if (line.match?.status === "matched" && !line.match.reversed) {
    return <div className="bankrec-action"><span className="tag green">{line.match.kind === "adjustment" ? "Recorded in books" : "Matched"}</span>{statementOpen && line.match.kind === "journal" && <button type="button" className="link-btn" disabled={busy} onClick={() => onUnmatch(line)}>Unmatch</button>}</div>;
  }
  if (!statementOpen) return null;
  if (mode === "find") {
    return <div className="bankrec-action bankrec-pick">
      {candidates === null ? <span className="muted">Looking in your books…</span> : candidates.length ? <ul>{candidates.slice(0, 5).map((entry) => <li key={entry.id}><span>{entry.accountingDate} · {entry.description}</span><button type="button" className="btn" disabled={busy} onClick={() => onMatch(line, entry.id)}>Match</button></li>)}</ul> : <span className="muted">No single journal of {money(line.amountMinor, currency)} on this account. If you recorded it as several entries (a loan EMI split into principal and interest, or a batch of deposits), match them together. If it is not in your books yet, record it from here.</span>}
      {candidates !== null && !candidates.length && <button type="button" className="btn" disabled={busy} onClick={async () => { setMode("group"); setPicked([]); setCandidates(null); setCandidates(await onGroupCandidates(line)); }}>Match several entries</button>}
      <button type="button" className="link-btn" onClick={() => setMode(null)}>Cancel</button>
    </div>;
  }
  if (mode === "group") {
    const total = (candidates ?? []).filter((entry) => picked.includes(entry.id)).reduce((sum, entry) => sum + entry.effectMinor, 0);
    const remaining = line.amountMinor - total;
    return <form className="bankrec-action bankrec-pick" onSubmit={(event) => { event.preventDefault(); onMatchGroup(line, picked); }}>
      {candidates === null ? <span className="muted">Looking in your books…</span> : candidates.length ? <fieldset><legend>Tick the entries that make up {money(line.amountMinor, currency)}</legend>{candidates.map((entry) => <label key={entry.id}><input type="checkbox" checked={picked.includes(entry.id)} onChange={() => setPicked((current) => current.includes(entry.id) ? current.filter((id) => id !== entry.id) : [...current, entry.id])} /> {entry.accountingDate} · {entry.description} · {money(entry.effectMinor, currency)}</label>)}</fieldset> : <span className="muted">No unmatched entries on this account within a month of this line.</span>}
      <p role="status" className={remaining === 0 && picked.length >= 2 ? "muted" : ""}>{remaining === 0 && picked.length >= 2 ? "These add up to the bank line." : `Still to match: ${money(remaining, currency)}`}</p>
      <div className="bankrec-buttons"><button className="btn btn-primary" disabled={busy || remaining !== 0 || picked.length < 2}>Match together</button><button type="button" className="link-btn" onClick={() => setMode(null)}>Cancel</button></div>
    </form>;
  }
  if (mode === "adjust") {
    const into = line.amountMinor > 0;
    return <form className="bankrec-action bankrec-pick" onSubmit={(event) => { event.preventDefault(); onAdjust(line, counter, note); }}>
      <label>{into ? "Money in from" : "Money out for"}<select required value={counter} onChange={(event) => setCounter(event.target.value)}><option value="">Choose account</option>{accounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</select></label>
      <label>Note (optional)<input maxLength="200" value={note} onChange={(event) => setNote(event.target.value)} placeholder={into ? "Interest credited" : "Bank charges"} /></label>
      <div className="bankrec-buttons"><button className="btn btn-primary" disabled={busy || !counter}>Post journal</button><button type="button" className="link-btn" onClick={() => setMode(null)}>Cancel</button></div>
    </form>;
  }
  return <div className="bankrec-action">
    {line.match?.reversed && <span className="tag warning">Its journal was reversed — match again</span>}
    {suggestion && <><span className="bankrec-suggestion">Looks like “{suggestion.entryDescription}” ({suggestion.entryDate})</span><button type="button" className="btn btn-primary" disabled={busy} onClick={() => onMatch(line, suggestion.entryId)}>Accept</button></>}
    <button type="button" className="btn" disabled={busy} onClick={async () => { setMode("find"); setCandidates(null); setCandidates(await onCandidates(line)); }}>Find match</button>
    <button type="button" className="btn" disabled={busy} onClick={() => setMode("adjust")}>Record in books</button>
  </div>;
}

export function BankReconciliationPage() {
  const [accounts, setAccounts] = useState(null); const [currency, setCurrency] = useState(null); const [statements, setStatements] = useState([]);
  const [selectedId, setSelectedId] = useState(""); const [detail, setDetail] = useState(null);
  const [form, setForm] = useState(emptyImport); const [error, setError] = useState(""); const [notice, setNotice] = useState(""); const [busy, setBusy] = useState("");

  const openStatement = useCallback(async (id) => { setSelectedId(id); try { setDetail(id ? await api.bankStatement(id) : null); } catch (cause) { setError(cause.message); } }, []);
  const load = useCallback(async () => {
    setError("");
    try {
      const [list, chart, trial] = await Promise.all([api.bankStatements(), api.accountingAccounts({ includeInactive: true }), api.accountingTrialBalance().catch(() => null)]);
      setStatements(list); setAccounts(chart); setCurrency(trial?.functionalCurrency ?? null);
      if (selectedId) setDetail(await api.bankStatement(selectedId).catch(() => null));
    } catch (cause) { setError(cause.message); setAccounts([]); }
  }, [selectedId]);
  useEffect(() => { load(); }, [load]);

  const bankAccounts = useMemo(() => (accounts ?? []).filter((account) => account.type === "asset" && account.isActive), [accounts]);
  const counterAccounts = useMemo(() => (accounts ?? []).filter((account) => account.isActive && account.id !== detail?.statement.bankAccountId), [accounts, detail]);
  const run = async (name, operation, message) => { setBusy(name); setError(""); setNotice(""); try { const result = await operation(); if (message) setNotice(message); await load(); return result; } catch (cause) { setError(cause.message); return null; } finally { setBusy(""); } };

  const submitImport = async (event) => {
    event.preventDefault();
    let openingBalanceMinor; let closingBalanceMinor;
    try { openingBalanceMinor = signedMinor(form.opening, currency); closingBalanceMinor = signedMinor(form.closing, currency); } catch (cause) { setError(cause.message); return; }
    const csv = await form.file.text();
    const result = await run("import", () => api.importBankStatement({ bankAccountId: form.bankAccountId, name: form.name, openingBalanceMinor, closingBalanceMinor, dateFormat: form.dateFormat, csv }), "Statement imported. Review the suggested matches below.");
    if (result) { setForm({ ...emptyImport, bankAccountId: form.bankAccountId }); event.target.reset(); await openStatement(result.id); }
  };

  if (accounts === null) return <div className="empty-state" role={error ? "alert" : "status"}><h2>{error ? "Bank reconciliation is unavailable" : "Loading bank reconciliation…"}</h2><p>{error || "Reading statements and accounts."}</p></div>;

  const statement = detail?.statement; const open = statement?.status === "open";
  const suggestionFor = new Map((detail?.suggestions ?? []).map((item) => [item.lineId, item]));
  const unmatched = statement?.lines.filter((line) => line.match?.status !== "matched" || line.match.reversed).length ?? 0;
  const acceptAll = async () => { for (const item of detail.suggestions) { const done = await run("accept-all", () => api.matchBankLine(statement.id, item.lineId, item.entryId)); if (!done) return; } setNotice(`${detail.suggestions.length} suggested matches accepted.`); };

  return <section className="receivables-page bankrec-page">
    <header className="page-heading"><div><p className="eyebrow">Books to bank</p><h1>Bank reconciliation</h1><p className="page-blurb">Import a statement from your bank and tick each line off against your books. Nothing is matched or posted until you confirm it, and BusinessOS never connects to your bank.</p></div><Link className="btn" to="/accounting">Open ledger</Link></header>
    {error ? <p className="auth-error" role="alert">{error}</p> : null}{notice ? <p className="notice" role="status">{notice}</p> : null}

    {!bankAccounts.length || !currency ? <div className="empty-state"><h2>Set up accounting first</h2><p>Reconciliation needs your chart of accounts with a bank account (an asset account such as “Bank”).</p><Link className="btn btn-primary" to="/accounting">Set up accounting</Link></div> :
      <form className="accounting-panel billing-form" onSubmit={submitImport}>
        <h2>Import a statement</h2>
        <p className="muted">Download the statement from your bank's website as CSV. Columns can be named Date, Narration or Description, and either Amount or Withdrawal and Deposit.</p>
        <div className="billing-fields">
          <label>Bank account<select required value={form.bankAccountId} onChange={(event) => setForm({ ...form, bankAccountId: event.target.value })}><option value="">Choose account</option>{bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.code} · {account.name}</option>)}</select></label>
          <label>Opening balance<input required inputMode="decimal" value={form.opening} onChange={(event) => setForm({ ...form, opening: event.target.value })} placeholder="0.00" /></label>
          <label>Closing balance<input required inputMode="decimal" value={form.closing} onChange={(event) => setForm({ ...form, closing: event.target.value })} placeholder="0.00" /></label>
          <label>Dates are written<select value={form.dateFormat} onChange={(event) => setForm({ ...form, dateFormat: event.target.value })}><option value="DMY">Day/Month/Year (31/12/2026)</option><option value="MDY">Month/Day/Year (12/31/2026)</option><option value="YMD">Year-Month-Day (2026-12-31)</option></select></label>
          <label>Statement file (CSV)<input required type="file" accept=".csv,text/csv" onChange={(event) => setForm({ ...form, file: event.target.files?.[0] ?? null })} /></label>
          <label>Name (optional)<input maxLength="120" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} placeholder="November statement" /></label>
        </div>
        <button className="btn btn-primary" disabled={Boolean(busy) || !form.file}>{busy === "import" ? "Importing…" : "Import statement"}</button>
      </form>}

    <section className="accounting-panel receivables-list"><h2>Statements</h2>{statements.length ? <div className="accounting-table-wrap"><table><thead><tr><th>Statement</th><th>Period</th><th>Matched</th><th>Status</th></tr></thead><tbody>{statements.map((item) => <tr key={item.id} className={item.id === selectedId ? "is-selected" : ""} onClick={() => openStatement(item.id)}><td><button type="button" className="receivables-row-button">{item.name}</button></td><td>{item.from} to {item.to}</td><td>{item.matchedCount} of {item.lineCount}</td><td>{item.status === "reconciled" ? <span className="tag green">Reconciled</span> : <span className="tag warning">In progress</span>}</td></tr>)}</tbody></table></div> : <p className="muted">No statements yet. Import one above to start.</p>}</section>

    {statement && <section className="accounting-panel bankrec-detail">
      <div className="accounting-section-head"><div><p className="eyebrow">{open ? `${unmatched} line${unmatched === 1 ? "" : "s"} left` : "Reconciled"}</p><h2>{statement.name}</h2><p className="muted">{statement.from} to {statement.to} · opening {money(statement.openingBalanceMinor, statement.currency)} · closing {money(statement.closingBalanceMinor, statement.currency)}</p></div>
        {open && <div className="bankrec-buttons">{detail.suggestions.length > 0 && <button type="button" className="btn" disabled={Boolean(busy)} onClick={acceptAll}>Accept {detail.suggestions.length} suggestion{detail.suggestions.length === 1 ? "" : "s"}</button>}<button type="button" className="btn btn-primary" disabled={Boolean(busy) || unmatched > 0} onClick={() => run("complete", () => api.completeBankStatement(statement.id), "Reconciliation finished. The receipt below is permanent.")}>Finish reconciliation</button></div>}
      </div>
      {statement.receipt && <div className={`bankrec-receipt${statement.receipt.differenceMinor ? " has-difference" : ""}`}>
        <p><b>{statement.receipt.differenceMinor ? "Books and bank differ" : "Books agree with the bank"}</b></p>
        <dl><div><dt>Bank closing balance</dt><dd>{money(statement.receipt.closingBalanceMinor, statement.currency)}</dd></div><div><dt>Books balance on {statement.receipt.through}</dt><dd>{money(statement.receipt.ledgerBalanceMinor, statement.currency)}</dd></div><div><dt>In books, not yet in bank</dt><dd>{money(statement.receipt.outstandingMinor, statement.currency)} ({statement.receipt.outstandingEntryIds.length})</dd></div><div><dt>Difference</dt><dd>{money(statement.receipt.differenceMinor, statement.currency)}</dd></div></dl>
        {statement.receipt.differenceMinor !== 0 && <p className="muted">A difference usually means the opening bank balance, or activity before this statement, was never entered in your books. Post an opening-balance journal in Accounting, then reconcile the next statement.</p>}
        <small className="muted">Receipt {statement.receipt.receiptDigest.slice(0, 16)}… · {new Date(statement.receipt.completedAt).toLocaleString()}</small>
      </div>}
      <div className="bankrec-lines" role="list">
        {statement.lines.map((line) => <div role="listitem" key={line.id} className={`bankrec-line${line.match?.status === "matched" && !line.match.reversed ? " is-matched" : ""}`}>
          <div className="bankrec-line-main"><span className="bankrec-date">{line.date}</span><span className="bankrec-desc">{line.description}{line.reference && <small className="muted"> · {line.reference}</small>}</span><strong className={line.amountMinor > 0 ? "bankrec-in" : "bankrec-out"}>{line.amountMinor > 0 ? "+" : "−"}{money(Math.abs(line.amountMinor), statement.currency)}</strong></div>
          <LineAction line={line} suggestion={suggestionFor.get(line.id)} statementOpen={open} accounts={counterAccounts} currency={statement.currency} busy={Boolean(busy)}
            onMatch={(target, entryId) => run("match", () => api.matchBankLine(statement.id, target.id, entryId), "Matched.")}
            onUnmatch={(target) => run("unmatch", () => api.unmatchBankLine(statement.id, target.id), "Unmatched.")}
            onCandidates={(target) => api.bankLineCandidates(statement.id, target.id).catch((cause) => { setError(cause.message); return []; })}
            onGroupCandidates={(target) => api.bankLineGroupCandidates(statement.id, target.id).catch((cause) => { setError(cause.message); return []; })}
            onMatchGroup={(target, entryIds) => run("match", () => api.matchBankLineGroup(statement.id, target.id, entryIds), "Matched to several entries.")}
            onAdjust={(target, counterAccountId, description) => run("adjust", () => api.recordBankAdjustment(statement.id, target.id, { counterAccountId, description }), "Journal posted and matched.")} />
        </div>)}
      </div>
    </section>}
  </section>;
}
