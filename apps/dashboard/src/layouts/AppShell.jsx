import { useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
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

export function AppShell({ navigation, badges, company }) {
  const { pathname } = useLocation();
  const [guideOpen, setGuideOpen] = useState(false);
  const [eyebrow, title, blurb] = HEADINGS[pathname] ?? ["Growth App", "", ""];
  // Name each page in the window/tab title (screen readers announce it; WCAG 2.4.2).
  const pageName = [...(navigation?.core ?? []), ...(navigation?.plugins ?? []), ...(navigation?.platform ?? [])].filter((item) => item.route && (pathname === item.route || (item.route !== "/" && pathname.startsWith(`${item.route}/`)))).sort((left, right) => right.route.length - left.route.length)[0]?.title || title;
  useEffect(() => { document.title = pageName ? `${pageName} · BusinessOS` : "BusinessOS"; }, [pageName]);

  return (
    <div className="shell">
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
      <GuideLauncher open={guideOpen} onClick={() => setGuideOpen((value) => !value)} />
    </div>
  );
}
