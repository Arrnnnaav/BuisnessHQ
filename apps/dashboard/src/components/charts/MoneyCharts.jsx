import { useState } from "react";
import "./charts.css";
import { formatAccountingMoney as money, accountingCurrencyDigits, moneyLocale } from "../../core/accounting/accounting-money.js";

// Small, dependency-free SVG charts for money pages. Colours come from the validated
// palette in charts.css (income/expense categorical pair, ordinal blue ramp for aging);
// every chart has a hover tooltip and a table view, so colour never carries meaning alone.

const W = 720; const H = 240; const PAD = { top: 16, right: 16, bottom: 28, left: 64 };
const plotW = W - PAD.left - PAD.right; const plotH = H - PAD.top - PAD.bottom;
const monthLabel = (key, long = false) => new Intl.DateTimeFormat(undefined, { month: long ? "long" : "short", year: long ? "numeric" : undefined, timeZone: "UTC" }).format(new Date(`${key}-01T00:00:00Z`));
const compact = (minor, currency) => new Intl.NumberFormat(moneyLocale(currency), { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(minor / (10 ** accountingCurrencyDigits(currency)));

// "Nice" axis: 4–5 round ticks covering [min, max], always including zero.
function ticks(min, max) {
  const lo = Math.min(0, min); const hi = Math.max(0, max);
  if (lo === hi) return [0, 1];
  const raw = (hi - lo) / 4; const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((n) => n * power).find((n) => n >= raw);
  const out = []; for (let value = Math.floor(lo / step) * step; value <= hi + step * 0.001; value += step) out.push(Math.round(value));
  if (out.at(-1) < hi) out.push(out.at(-1) + step);
  return out;
}

function Axis({ scale, values, currency }) {
  return <g className="chart-axis">{values.map((value) => <g key={value}><line x1={PAD.left} x2={W - PAD.right} y1={scale(value)} y2={scale(value)} className={value === 0 ? "chart-baseline" : "chart-grid"} /><text x={PAD.left - 8} y={scale(value)} dy="0.32em" textAnchor="end">{compact(value, currency)}</text></g>)}</g>;
}

function Tooltip({ tip }) {
  if (!tip) return null;
  // Clamp horizontally so edge months stay readable; "below" hangs it inside the plot.
  return <div className={`chart-tooltip${tip.below ? " chart-tooltip-below" : ""}`} style={{ left: `${Math.min(86, Math.max(14, tip.x / W * 100))}%`, top: `${tip.y / H * 100}%` }} role="status"><strong>{tip.title}</strong>{tip.rows.map(([label, value, swatch]) => <span key={label}>{swatch && <i className={`chart-swatch ${swatch}`} />}{label}<b>{value}</b></span>)}</div>;
}

function TableView({ caption, head, rows }) {
  return <details className="chart-table"><summary>Show as table</summary><table><caption className="visually-hidden">{caption}</caption><thead><tr>{head.map((cell) => <th key={cell} scope="col">{cell}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row[0]}>{row.map((cell, index) => index === 0 ? <th key={index} scope="row">{cell}</th> : <td key={index}>{cell}</td>)}</tr>)}</tbody></table></details>;
}

// Income vs expenses per month: paired columns on one axis (same unit), net in the tooltip.
export function IncomeExpenseChart({ months, currency }) {
  const [hover, setHover] = useState(null);
  if (!months?.length || months.every((row) => !row.revenueMinor && !row.expenseMinor)) return <p className="muted chart-empty">Income and expenses will chart here once journals are posted in this period.</p>;
  const axis = ticks(Math.min(...months.map((row) => Math.min(row.revenueMinor, row.expenseMinor))), Math.max(...months.map((row) => Math.max(row.revenueMinor, row.expenseMinor))));
  const y = (value) => PAD.top + plotH - (value - axis[0]) / (axis.at(-1) - axis[0]) * plotH;
  const band = plotW / months.length; const bar = Math.min(18, (band - 10) / 2); // ~24px once the SVG scales to a wide panel
  const cols = months.map((row, index) => ({ row, x: PAD.left + index * band + band / 2 }));
  const column = (x, value, cls) => { const top = Math.min(y(value), y(0)); const height = Math.abs(y(value) - y(0)); const r = Math.min(4, height); return height ? <path className={cls} d={value >= 0 ? `M${x},${y(0)}V${top + r}q0,-${r} ${r},-${r}h${bar - 2 * r}q${r},0 ${r},${r}V${y(0)}Z` : `M${x},${y(0)}V${top + height - r}q0,${r} ${r},${r}h${bar - 2 * r}q${r},0 ${r},-${r}V${y(0)}Z`} /> : null; };
  const active = hover == null ? null : cols[hover];
  return <figure className="chart">
    <div className="chart-legend"><span><i className="chart-swatch swatch-income" />Income</span><span><i className="chart-swatch swatch-expense" />Expenses</span></div>
    <div className="chart-frame">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Income and expenses by month, ${monthLabel(months[0].month, true)} to ${monthLabel(months.at(-1).month, true)}`} onMouseLeave={() => setHover(null)}>
        <Axis scale={y} values={axis} currency={currency} />
        {active && <rect className="chart-hover-band" x={active.x - band / 2} y={PAD.top} width={band} height={plotH} />}
        {cols.map(({ row, x }) => <g key={row.month}>{column(x - bar - 1, row.revenueMinor, "mark-income")}{column(x + 1, row.expenseMinor, "mark-expense")}</g>)}
        {cols.map(({ row, x }, index) => (months.length <= 12 || index % Math.ceil(months.length / 12) === 0) && <text key={row.month} className="chart-axis-label" x={x} y={H - 8} textAnchor="middle">{monthLabel(row.month)}</text>)}
        {cols.map(({ row, x }, index) => <rect key={row.month} className="chart-hit" x={x - band / 2} y={PAD.top} width={band} height={plotH} onMouseEnter={() => setHover(index)} />)}
      </svg>
      <Tooltip tip={active && { x: active.x, y: PAD.top, below: true, title: monthLabel(active.row.month, true), rows: [["Income", money(active.row.revenueMinor, currency), "swatch-income"], ["Expenses", money(active.row.expenseMinor, currency), "swatch-expense"], [active.row.netMinor >= 0 ? "Profit" : "Loss", money(active.row.netMinor, currency)]] }} />
    </div>
    <TableView caption="Income and expenses by month" head={["Month", "Income", "Expenses", "Profit or loss"]} rows={months.map((row) => [monthLabel(row.month, true), money(row.revenueMinor, currency), money(row.expenseMinor, currency), money(row.netMinor, currency)])} />
  </figure>;
}

// Closing cash at each month end: one line, crosshair tooltip, zero line when it dips below.
export function CashTrendChart({ months, currency }) {
  const [hover, setHover] = useState(null);
  if (!months?.length) return null;
  const values = months.map((row) => row.closingCashMinor);
  const axis = ticks(Math.min(...values), Math.max(...values));
  const y = (value) => PAD.top + plotH - (value - axis[0]) / (axis.at(-1) - axis[0]) * plotH;
  const step = months.length > 1 ? plotW / (months.length - 1) : 0;
  const points = months.map((row, index) => ({ row, x: PAD.left + (months.length > 1 ? index * step : plotW / 2), y: y(row.closingCashMinor) }));
  const active = hover == null ? null : points[hover];
  const last = points.at(-1);
  return <figure className="chart">
    <div className="chart-frame">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Cash at month end, from ${money(values[0], currency)} to ${money(values.at(-1), currency)}`} onMouseLeave={() => setHover(null)}>
        <Axis scale={y} values={axis} currency={currency} />
        <polyline className="mark-cash" points={points.map((point) => `${point.x},${point.y}`).join(" ")} />
        <circle className="mark-cash-dot" cx={last.x} cy={last.y} r="4" />
        {active && <><line className="chart-crosshair" x1={active.x} x2={active.x} y1={PAD.top} y2={PAD.top + plotH} /><circle className="mark-cash-dot" cx={active.x} cy={active.y} r="4" /></>}
        {points.map((point, index) => (months.length <= 12 || index % Math.ceil(months.length / 12) === 0) && <text key={point.row.month} className="chart-axis-label" x={point.x} y={H - 8} textAnchor="middle">{monthLabel(point.row.month)}</text>)}
        {points.map((point, index) => <rect key={point.row.month} className="chart-hit" x={point.x - (step || plotW) / 2} y={PAD.top} width={step || plotW} height={plotH} onMouseEnter={() => setHover(index)} />)}
      </svg>
      <Tooltip tip={active && { x: active.x, y: active.y, title: `End of ${monthLabel(active.row.month, true)}`, rows: [["Cash", money(active.row.closingCashMinor, currency)]] }} />
    </div>
    <TableView caption="Cash at month end" head={["Month", "Closing cash"]} rows={months.map((row) => [monthLabel(row.month, true), money(row.closingCashMinor, currency)])} />
  </figure>;
}

const AGING = [["current", "Not yet due"], ["days1To30", "1–30 days late"], ["days31To60", "31–60 days late"], ["days61To90", "61–90 days late"], ["days91Plus", "Over 90 days late"]];

// One segmented bar of outstanding money by lateness. Ordinal blue ramp: darker = later.
export function AgingBar({ buckets, currency, noun = "invoice" }) {
  const [hover, setHover] = useState(null);
  const total = AGING.reduce((sum, [key]) => sum + (buckets?.[key]?.totalMinor ?? 0), 0);
  if (!currency || !total) return null;
  let before = 0;
  const parts = AGING.map(([key, label], index) => ({ key, label, index, ...buckets[key] })).filter((part) => part.totalMinor > 0).map((part) => { const mid = (before + part.totalMinor / 2) / total * 100; before += part.totalMinor; return { ...part, mid }; });
  const late = total - (buckets.current?.totalMinor ?? 0);
  return <figure className="chart aging-chart" aria-label="Outstanding by how late it is">
    <p className="aging-headline"><strong>{Math.round(late / total * 100)}%</strong> of {money(total, currency)} is past due</p>
    <div className="aging-bar" role="img" aria-label={parts.map((part) => `${part.label}: ${money(part.totalMinor, currency)}`).join("; ")} onMouseLeave={() => setHover(null)}>
      {parts.map((part) => <span key={part.key} className={`aging-seg aging-${part.index}`} style={{ flexGrow: part.totalMinor }} onMouseEnter={() => setHover(part)} />)}
      {hover && <div className="chart-tooltip aging-tip" style={{ left: `${Math.min(88, Math.max(12, hover.mid))}%` }} role="status"><strong>{hover.label}</strong><span>{hover.count} {noun}{hover.count === 1 ? "" : "s"}<b>{money(hover.totalMinor, currency)}</b></span><span>Share<b>{Math.round(hover.totalMinor / total * 100)}%</b></span></div>}
    </div>
    <div className="chart-legend">{parts.map((part) => <span key={part.key}><i className={`chart-swatch aging-${part.index}`} />{part.label}</span>)}</div>
  </figure>;
}
