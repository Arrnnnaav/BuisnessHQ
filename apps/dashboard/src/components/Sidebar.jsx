import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";

// Manifest icons may be a glyph or an asset path, and the referenced files do not all
// exist yet. Render a real image only when one resolves; otherwise fall back to a glyph
// so the sidebar never shows a raw file path.
function NavIcon({ icon, title }) {
  const isPath = typeof icon === "string" && (icon.startsWith("/") || icon.startsWith("http"));
  if (!isPath) return <span className="nav-icon" aria-hidden="true">{icon ?? "▦"}</span>;
  return (
    <span className="nav-icon" aria-hidden="true">
      <img
        src={icon}
        alt=""
        className="nav-icon-img"
        onError={(event) => { event.currentTarget.replaceWith(document.createTextNode("▦")); }}
      />
    </span>
  );
}

// Owners think in jobs, not in "core/platform", so the registry's three sections are
// regrouped here. Anything the grouping does not name lands in More, so a new registry
// entry can never disappear. Money and More fold; the group holding the current page
// always opens.
const GROUPS = [
  { key: "daily", label: "", ids: ["home", "needs-you", "tasks", "ask"] },
  { key: "money", label: "Money", ids: ["receivables", "billing", "payables", "bank-reconciliation", "accounting", "financial-reports"], fold: true },
  { key: "customers", label: "Customers & growth", ids: ["whatsapp-automation", "social-publishing"], plugins: true },
  { key: "business", label: "Your business", ids: ["business-profile", "company-brain"] },
  { key: "more", label: "More tools", ids: ["apps", "connections", "pointai-guide", "activity", "test-lab"], fold: true, closed: true, rest: true },
  { key: "footer", label: "", ids: ["marketplace", "settings"] },
];
const FOLD_KEY = "businessos.nav.folded";
const readFolded = () => { try { return JSON.parse(localStorage.getItem(FOLD_KEY)) ?? {}; } catch { return {}; } };

function NavItem({ item, badges }) {
  return (
    <NavLink
      to={item.route}
      end={item.route === "/apps"}
      className={({ isActive }) => ["nav-item", isActive ? "active" : "", item.active === false ? "nav-item-disabled" : ""].filter(Boolean).join(" ")}
      title={item.active === false ? `${item.title} is disabled` : item.title}
    >
      <NavIcon icon={item.icon} title={item.title} />
      <span className="nav-title">{item.title}</span>
      {item.active === false && <em className="nav-flag">Off</em>}
      {badges?.[item.badge] > 0 && <i className="nav-badge">{badges[item.badge]}</i>}
    </NavLink>
  );
}

function Group({ group, items, badges, folded, onToggle, extra }) {
  const { pathname } = useLocation();
  if (!items.length && !extra) return null;
  const holdsCurrent = items.some((item) => pathname === item.route || pathname.startsWith(`${item.route}/`));
  const open = !group.fold || holdsCurrent || !(folded[group.key] ?? group.closed ?? false);
  const id = `nav-group-${group.key}`;
  return (
    <div className={`nav-section${open ? "" : " nav-section-folded"}`}>
      {group.label && (group.fold
        ? <button type="button" className="nav-section-label nav-fold" aria-expanded={open} aria-controls={id} disabled={holdsCurrent} onClick={() => onToggle(group.key, open)}>{group.label}<span aria-hidden="true">{open ? "−" : "+"}</span></button>
        : <p className="nav-section-label">{group.label}</p>)}
      <div id={id} className="nav-group-items">
        {items.map((item) => <NavItem key={item.id} item={item} badges={badges} />)}
        {extra}
      </div>
    </div>
  );
}

export function Sidebar({ navigation, badges, company = "BusinessOS" }) {
  const { core, plugins, platform, loading, error } = navigation;
  const [folded, setFolded] = useState(readFolded);
  const toggle = (key, open) => setFolded((current) => { const next = { ...current, [key]: open }; try { localStorage.setItem(FOLD_KEY, JSON.stringify(next)); } catch { /* private mode */ } return next; });
  const fixed = [...core, ...platform];
  const named = new Set(GROUPS.flatMap((group) => group.ids));
  const itemsFor = (group) => [
    ...group.ids.map((id) => fixed.find((item) => item.id === id)).filter(Boolean),
    ...(group.plugins ? plugins : []),
    ...(group.rest ? fixed.filter((item) => !named.has(item.id)) : []),
  ];
  // Empty growth apps is a real state on a fresh install, so it gets a prompt.
  const addFirst = !loading && plugins.length === 0 && <NavLink to="/marketplace" className="nav-item nav-empty"><span className="nav-icon" aria-hidden="true">＋</span><span className="nav-title">Add your first app</span></NavLink>;
  return (
    <aside className="sidebar">
      <div className="brand">
        <span className="brand-mark">{company.slice(0, 1)}</span>
        <div>
          <b>{company}</b>
          <small>Business workspace</small>
        </div>
      </div>

      <nav aria-label="Primary">
        {GROUPS.map((group) => <Group key={group.key} group={group} items={itemsFor(group)} badges={badges} folded={folded} onToggle={toggle} extra={group.plugins ? addFirst : null} />)}
      </nav>

      {error && <div className="sidebar-footer"><span className="status-dot status-dot-warn" /> Menu could not refresh. Reload the page.</div>}
    </aside>
  );
}
