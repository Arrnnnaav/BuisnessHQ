import { useEffect, useState } from "react";
import { api } from "../../services/api.js";
import { catalogCsv } from "./catalog-csv.js";

export function CatalogWorkspace() {
  const [workbook, setWorkbook] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [files, setFiles] = useState(null);
  const [preview, setPreview] = useState(null);
  const refresh = async () => { try { setWorkbook(await api.catalogWorkbook()); setError(null); } catch (cause) { setError(cause); } };
  useEffect(() => { refresh(); }, []);
  const change = async (operation) => {
    setBusy(true); setError(null); setNotice("");
    try {
      const result = await api.catalogWorkbookOperation(operation);
      if (!Array.isArray(result?.rows) || !Array.isArray(result?.columns)) throw new Error("Incomplete catalog response");
      setWorkbook(result); if (result.auditWarning) setNotice(result.auditWarning);
    } catch (cause) {
      if (!cause.status || cause.status === 408 || cause.status >= 500) {
        try { setWorkbook(await api.catalogWorkbook()); setError(new Error("We could not confirm whether the catalog change was saved. Check the refreshed catalog before retrying.")); }
        catch { setError(new Error("We could not confirm whether the catalog change was saved or refresh the catalog. Reload and check before retrying.")); }
      } else {
        try { setWorkbook(await api.catalogWorkbook()); setError(new Error(`${cause.message} The catalog was refreshed.`)); }
        catch { setError(new Error(`${cause.message} The catalog could not be refreshed; reload before continuing.`)); }
      }
    } finally { setBusy(false); }
  };
  const review = async (selected) => {
    setBusy(true); setError(null); setNotice(""); setPreview(null);
    try {
      const result = await api.catalogWorkbookPreview({ files: selected });
      if (typeof result?.reviewToken !== "string" || !Array.isArray(result.changes) || !Array.isArray(result.added) || !Number.isSafeInteger(result.addedRows) || result.addedRows !== result.added.length || !Array.isArray(result.columns)) throw new Error("Import review response was incomplete. Try again.");
      setPreview(result);
    } catch (cause) { setError(cause); }
    finally { setBusy(false); }
  };
  const selectFiles = async (event) => {
    const selected = [...event.target.files]; event.target.value = ""; setFiles(null); setPreview(null); setError(null); setNotice("");
    if (!selected.length) return;
    if (selected.reduce((sum, file) => sum + file.size, 0) > 1_000_000) { setError(new Error("Choose files totaling no more than 1 MB.")); return; }
    setBusy(true);
    try {
      const prepared = await Promise.all(selected.map(async (file) => file.name.toLowerCase().endsWith(".xlsx") ? ({ name: file.name, format: "xlsx", content: arrayBufferToBase64(await file.arrayBuffer()) }) : ({ name: file.name, format: "csv", content: await file.text() })));
      setFiles(prepared); await review(prepared);
    } catch (cause) { setError(cause); }
    finally { setBusy(false); }
  };
  const applyImport = async () => {
    setBusy(true); setError(null); setNotice("");
    try {
      const result = await api.catalogWorkbookImport({ files, reviewToken: preview.reviewToken });
      if (!result?.workbook || !Array.isArray(result.workbook.rows) || !Array.isArray(result.workbook.columns)) throw new Error("Import response was incomplete");
      setWorkbook(result.workbook); setPreview(null); setFiles(null); setNotice(`Catalog import applied.${result.auditWarning ? ` ${result.auditWarning}` : ""}`);
    } catch (cause) {
      setPreview(null);
      if (!cause.status || cause.status === 408 || cause.status >= 500) {
        setFiles(null);
        try { const latest = await api.catalogWorkbook(); setWorkbook(latest); setError(new Error("We could not confirm whether the import completed. Check the refreshed catalog before importing again.")); }
        catch { setError(new Error("We could not confirm whether the import completed or refresh the catalog. Reload and check before importing again.")); }
      } else setError(cause);
    } finally { setBusy(false); }
  };
  const showCells = (cells) => <dl>{Object.entries(cells).map(([id, value]) => <div key={id}><dt>{preview.columns.find((column) => column.id === id)?.name ?? id}</dt><dd>{String(value ?? "") || "(empty)"}</dd></div>)}</dl>;
  if (!workbook) return error ? <div role="alert"><p>{error.message}</p><button type="button" className="btn" onClick={refresh}>Retry catalog</button></div> : <p className="notice">Loading catalog…</p>;
  return <div>
    <header className="plugin-header"><div><p className="eyebrow">Business App</p><h2>Catalog</h2><p className="plugin-description">A flexible spreadsheet for products, services, pricing, and any business columns you need.</p></div></header>
    {error && <p className="auth-error" role="alert">{error.message}</p>}
    <div className="row-actions">
      <button className="btn" disabled={busy || Boolean(preview)} onClick={() => { const name = prompt("New column name"); if (name) change({ type: "add-column", name }); }}>Add column</button>
      <button className="btn" disabled={busy || Boolean(preview)} onClick={() => change({ type: "add-row", cells: {} })}>Add row</button>
      <button className="btn" disabled={busy || Boolean(preview)} onClick={() => { const range = prompt("Merge range, e.g. r1:r1:c1:c2"); if (range) change({ type: "merge-cells", range }); }}>Merge range</button>
      <button className="btn" disabled={busy} onClick={() => { const url = URL.createObjectURL(new Blob([catalogCsv(workbook)], { type: "text/csv;charset=utf-8" })); const link = document.createElement("a"); link.href = url; link.download = "businessos-catalog.csv"; link.click(); URL.revokeObjectURL(url); }}>Export catalog CSV</button>
      {!window.businessosDesktop && <button className="btn" disabled={busy} onClick={async () => { try { const file = await api.catalogWorkbookExport(); const link = document.createElement("a"); link.href = `data:${file.contentType};base64,${file.data}`; link.download = file.filename; link.click(); } catch (cause) { setError(cause); } }}>Export XLSX</button>}
      <label className="btn">Review catalog {window.businessosDesktop ? "CSV" : "CSV/XLSX"} files<input hidden type="file" accept={window.businessosDesktop ? ".csv,text/csv" : ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"} multiple disabled={busy} onChange={selectFiles} /></label>
    </div>
    <p className="muted">CSV exports are unencrypted; keep them private. Formula-like cells are prefixed with an apostrophe. {window.businessosDesktop && "To import an Excel workbook, first save it as CSV. "}Imports match an existing row by SKU when provided, otherwise by name. Duplicate matches must be resolved before importing. Review all additions and changes before applying.</p>
    {notice && <p role="status">{notice}</p>}
    {files && !preview && <button className="btn" type="button" disabled={busy} onClick={() => review(files)}>Review selected files again</button>}
    {preview && <section className="card stack" aria-label="Catalog import review"><h3>Review catalog import</h3><p>{preview.addedRows} new rows · {preview.changes.length} matching rows updated. Nothing has been applied yet.</p>{preview.added.map((cells, index) => <div className="card" key={`new-${index}`}><h4>New row</h4>{showCells(cells)}</div>)}{preview.changes.map((item, index) => <div className="card" key={`change-${index}`}><h4>Matching row: {item.key}</h4><p>Before</p>{showCells(item.before)}<p>After</p>{showCells(item.after)}</div>)}<button className="btn btn-primary" type="button" disabled={busy} onClick={applyImport}>Apply reviewed catalog import</button><button className="btn" type="button" disabled={busy} onClick={() => { setPreview(null); setFiles(null); }}>Cancel import</button></section>}
    <div className="table-scroll"><table><thead><tr>{workbook.columns.map((column) => <th key={column.id}>{column.name}</th>)}</tr></thead><tbody>
      {workbook.rows.map((row, index) => <tr key={row.id}>{workbook.columns.map((column) => <td key={column.id}><input aria-label={`${column.name}, row ${index + 1}`} disabled={busy || Boolean(preview)} value={row.cells[column.id] ?? ""} onChange={(event) => { const value = event.target.value; setWorkbook((current) => ({ ...current, rows: current.rows.map((item) => item.id === row.id ? { ...item, cells: { ...item.cells, [column.id]: value } } : item) })); }} onFocus={(event) => { event.target.dataset.before = event.target.value; }} onBlur={(event) => event.target.value !== event.target.dataset.before && change({ type: "update-cell", rowId: row.id, columnId: column.id, value: event.target.value })} /></td>)}</tr>)}
    </tbody></table></div>
    <p className="muted">{workbook.rows.length} rows · {workbook.columns.length} columns · {workbook.mergedRanges.length} merged ranges</p>
  </div>;
}

function arrayBufferToBase64(buffer) { let binary = ""; for (const byte of new Uint8Array(buffer)) binary += String.fromCharCode(byte); return btoa(binary); }
