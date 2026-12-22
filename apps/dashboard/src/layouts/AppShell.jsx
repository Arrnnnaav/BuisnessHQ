import { useEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation } from "react-router-dom";
import { Sidebar } from "../components/Sidebar.jsx";
import { GuideLauncher, GuidePanel } from "../core/guide/GuidePanel.jsx";

// Standard page header (plan section 42): eyebrow, title, one-sentence explanation,
// primary actions on the right.
const HEADINGS = {
  "/home": ["Workspace", "Today", ""],
  "/company-brain": ["Your business", "Company Brain", "The verified facts your apps and AI rely on."],
  "/needs-you": ["Decisions", "Needs You", "Work waiting on your approval before anything leaves the building."],
  "/ask": ["Assistant", "Ask BusinessOS", "Ask about your business in plain language."],
  "/business-profile": ["Your business", "Business Profile", "The foundation every app and answer is grounded in."],
  "/tasks": ["Work", "Tasks", "Your to-do list, including work the system suggests."],
  "/pointai-guide": ["Guide", "PointAI Guide", "Guided walkthroughs for connecting external tools and services."],
  "/apps": ["Platform", "Apps & Features", "Everything installed, and how it is behaving."],
  "/marketplace": ["Platform", "Marketplace", "Add capabilities to your business."],
  "/connections": ["Platform", "AI & Connections", "Which AI runs your work, and which accounts are connected."],
  "/test-lab": ["Platform", "Test Lab", "Try actions safely. Nothing leaves your computer."],
  "/activity": ["Platform", "Activity", "Review workflow decisions, recorded results, and system events."],
  "/settings": ["Platform", "Settings", "Company, safety, notifications, and data."],
};

// Saving disables the button that was pressed (often through <fieldset disabled>), which
// silently drops focus to <body> and leaves the "Saved" message off-screen. Put focus back
// on that control once it is usable again and bring the newest status message into view.
function useKeepFocus() {
  useEffect(() => {
    let last = null; let status = null; let statusAt = 0;
    const onFocusIn = (event) => { if (event.target instanceof HTMLElement && event.target !== document.body) last = event.target; };
    const restore = () => {
      if (document.activeElement !== document.body || !last?.isConnected || last.matches(":disabled")) return;
      last.focus({ preventScroll: true });
      if (status?.isConnected && Date.now() - statusAt < 4000 && status.textContent.trim()) {
        const box = status.getBoundingClientRect();
        if (box.bottom < 0 || box.top > window.innerHeight) status.scrollIntoView({ block: "center" });
        else last.scrollIntoView({ block: "nearest" });
      } else last.scrollIntoView({ block: "nearest" });
    };
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const node = record.target.nodeType === 1 ? record.target : record.target.parentElement;
        if (record.type === "attributes") continue;
        const LIVE = '[role="status"], [role="alert"], [aria-live]';
        const added = [...record.addedNodes].find((item) => item.nodeType === 1 && (item.matches(LIVE) || item.querySelector(LIVE)));
        const live = added ? (added.matches(LIVE) ? added : added.querySelector(LIVE)) : node?.closest?.(LIVE);
        if (live && live.textContent.trim() && !/^Loading/i.test(live.textContent.trim())) { status = live; statusAt = Date.now(); }
      }
      if (document.activeElement === document.body && last) requestAnimationFrame(restore);
    });
    const main = document.getElementById("main-content");
    // A mouse click on empty space is a deliberate move away; only restore keyboard-driven focus.
    const onPointer = () => { last = null; };
    document.addEventListener("pointerdown", onPointer, true);
    document.addEventListener("focusin", onFocusIn);
    if (main) observer.observe(main, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["disabled"] });
    return () => { document.removeEventListener("pointerdown", onPointer, true); document.removeEventListener("focusin", onFocusIn); observer.disconnect(); };
  }, []);
}

export function AppShell({ navigation, badges, company }) {
  const { pathname, key: visit } = useLocation();
  const [guideOpen, setGuideOpen] = useState(false);
  // Phone layout: the full menu opens from the bottom bar and closes after each move.
  const [navOpen, setNavOpen] = useState(false);
  useEffect(() => { setNavOpen(false); }, [visit]); // also when the open page is chosen again
  // A new page starts at its top with focus on its heading, so keyboard and zoom users
  // (and screen readers) land on the page they opened. Not on first load.
  const firstRoute = useRef(true);
  useEffect(() => {
    if (firstRoute.current) { firstRoute.current = false; return; }
    window.scrollTo(0, 0);
    const frame = requestAnimationFrame(() => {
      const heading = document.querySelector("#main-content h1, #main-content h2");
      if (!heading || document.activeElement?.closest?.(".guide-panel")) return;
      if (!heading.hasAttribute("tabindex")) heading.setAttribute("tabindex", "-1");
      heading.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  useKeepFocus();
  const crm = (navigation?.plugins ?? []).find((item) => item.route?.startsWith("/apps/crm"));
  const [eyebrow, title, blurb] = HEADINGS[pathname] ?? ["Growth App", "", ""];
  // Name each page in the window/tab title (screen readers announce it; WCAG 2.4.2).
  const pageName = [...(navigation?.core ?? []), ...(navigation?.plugins ?? []), ...(navigation?.platform ?? [])].filter((item) => item.route && (pathname === item.route || (item.route !== "/" && pathname.startsWith(`${item.route}/`)))).sort((left, right) => right.route.length - left.route.length)[0]?.title || title;
  useEffect(() => { document.title = pageName ? `${pageName} · BusinessOS` : "BusinessOS"; }, [pageName]);

  return (
    <div className={`shell${navOpen ? " nav-open" : ""}`}>
      <a className="skip-link" href="#main-content">Skip to content</a>
      <Sidebar navigation={navigation} badges={badges} company={company} />
      <main id="main-content" tabIndex="-1">
        {title && (
          <header>
            <div>
              <p className="eyebrow">{eyebrow}</p>
              <h1>{title}</h1>
              {blurb && <p className="page-blurb">{blurb}</p>}
            </div>
          </header>
        )}
        <section className="view">
          <Outlet />
        </section>
      </main>

      {/* Core, so it is present on every page including an empty workspace. */}
      <GuidePanel open={guideOpen} onClose={() => setGuideOpen(false)} navigation={navigation} />
      <nav className="phone-bar" aria-label="Quick links">
        {!navOpen && <>
          <Link to="/home" aria-current={pathname === "/home" ? "page" : undefined}>Home</Link>
          {crm && <Link to={crm.route} aria-current={pathname.startsWith("/apps/crm") ? "page" : undefined}>Customers</Link>}
          <Link to="/tasks" aria-current={pathname === "/tasks" ? "page" : undefined}>Tasks</Link>
        </>}
        <button type="button" className="phone-bar-menu" aria-expanded={navOpen} onClick={() => setNavOpen((value) => !value)}>{navOpen ? "Close menu" : "Menu"}</button>
      </nav>
      <GuideLauncher open={guideOpen} onClick={() => setGuideOpen((value) => !value)} />
    </div>
  );
}
