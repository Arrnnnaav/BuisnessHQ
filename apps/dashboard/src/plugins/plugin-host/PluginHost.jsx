import { lazy, Suspense, useState } from "react";
import { useParams, Link, useNavigate } from "react-router-dom";
import { PluginPageShell } from "../plugin-shell/PluginPageShell.jsx";
import { api } from "../../services/api.js";

// Workspaces load on first visit so the shell does not ship every app's code up front.
const page = (load, name) => lazy(() => load().then((module) => ({ default: module[name] })));
const SeoWorkspace = page(() => import("../seo/SeoWorkspace.jsx"), "SeoWorkspace");
const CatalogWorkspace = page(() => import("../catalog/CatalogWorkspace.jsx"), "CatalogWorkspace");
const MetaAdsWorkspace = page(() => import("../meta-ads-team/MetaAdsWorkspace.jsx"), "MetaAdsWorkspace");
const OpenAIAdsWorkspace = page(() => import("../openai-ads/OpenAIAdsWorkspace.jsx"), "OpenAIAdsWorkspace");
const PricingWorkspace = page(() => import("../pricing/PricingWorkspace.jsx"), "PricingWorkspace");
const CustomerWorkWorkspace = page(() => import("../customer-work/CustomerWorkWorkspace.jsx"), "CustomerWorkWorkspace");
const GoogleBusinessWorkspace = page(() => import("../google-business/GoogleBusinessWorkspace.jsx"), "GoogleBusinessWorkspace");

// Resolves /apps/:pluginId against the navigation registry. Plugin-supplied page
// components will register here; until then every installed app gets the standard shell
// with a placeholder body, which is enough to exercise disable/uninstall.
const PLUGIN_PAGES = {
  seo: SeoWorkspace,
  catalog: CatalogWorkspace,
  pricing: PricingWorkspace,
  "meta-ads-team": MetaAdsWorkspace,
  openai_ads: OpenAIAdsWorkspace,
  crm: CustomerWorkWorkspace,
  projects: CustomerWorkWorkspace,
  quotations: CustomerWorkWorkspace,
  google_business: GoogleBusinessWorkspace,
};

export function registerPluginPage(id, component) { PLUGIN_PAGES[id] = component; }

export function PluginHost({ navigation }) {
  const { pluginId } = useParams();
  const navigate = useNavigate();
  const [error, setError] = useState(null);
  const plugin = navigation.plugins.find((item) => item.id === pluginId);

  if (navigation.loading) return <p className="notice">Loading…</p>;

  if (!plugin) {
    return (
      <div className="empty-state">
        <h2>That app isn’t installed</h2>
        <p>It may have been uninstalled, or it was never added to this company.</p>
        <Link className="btn" to="/marketplace">Browse the Marketplace</Link>
      </div>
    );
  }

  const Page = PLUGIN_PAGES[plugin.id];

  // The server refuses a disable or uninstall that would break another installed app.
  // That refusal is shown here rather than swallowed, because it names what to do first.
  const run = async (action) => {
    setError(null);
    try { await action(); await navigation.reload(); return true; }
    catch (cause) { setError(cause); return false; }
  };

  return (
    <PluginPageShell
      plugin={{ ...plugin, description: plugin.description ?? "" }}
      error={error}
      onDisable={(disable) => run(() => (disable ? api.disable(plugin.id) : api.enable(plugin.id)))}
      onUninstall={async ({ keepData }) => {
        if (await run(() => api.uninstall(plugin.id, { keepData }))) navigate("/apps");
      }}
    >
      {Page ? <Suspense fallback={<p className="notice">Loading…</p>}><Page key={plugin.id} plugin={plugin} /></Suspense> : (
        <p className="notice">
          {plugin.title} is installed and its workspace is being built. Management actions below work now.
        </p>
      )}
    </PluginPageShell>
  );
}
