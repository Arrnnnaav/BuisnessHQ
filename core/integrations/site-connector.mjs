import { WordPressStagingConnector } from "../../integrations/wordpress/connector.mjs";
import { GitSiteConnector } from "../../integrations/git-site/connector.mjs";

// SiteConnector (spec R7): the shape shared by the WordPress staging connector and the
// git-site connector. `publish` is optional: WordPress production publish is hard-denied,
// so the WordPress connector deliberately has none.
export const SITE_CONNECTOR_METHODS = Object.freeze(["health", "snapshot", "createDraft", "getDraft", "updateOwnedDraft", "rollbackOwnedDraft"]);
export const SITE_CONNECTOR_OPTIONAL_METHODS = Object.freeze(["publish"]);
export const SITE_CONNECTOR_PROVIDERS = Object.freeze({ git_site: "git_site", wordpress_staging: "wordpress_staging" });

export const assertSiteConnector = (candidate) => {
  if (!candidate || typeof candidate !== "object") throw new TypeError("Site connector must be an object");
  const missing = SITE_CONNECTOR_METHODS.filter((name) => typeof candidate[name] !== "function");
  if (missing.length) throw new TypeError(`Site connector is missing: ${missing.join(", ")}`);
  for (const name of SITE_CONNECTOR_OPTIONAL_METHODS) if (candidate[name] !== undefined && typeof candidate[name] !== "function") throw new TypeError(`Site connector '${name}' must be a function`);
  return candidate;
};

const readConfig = (vault, ownerId, provider) => { const raw = vault?.get?.(ownerId, provider); if (!raw) return null; try { return JSON.parse(raw); } catch { throw new Error(`Stored ${provider} configuration is unreadable`); } };

export const siteConnectionSummaries = (vault, ownerId) => {
  const git = readConfig(vault, ownerId, "git_site");
  const wordpress = readConfig(vault, ownerId, "wordpress_staging");
  return [
    ...(git ? [{ id: "git_site", kind: "git_site", owner: git.owner, repo: git.repo, defaultBranch: git.defaultBranch, siteUrl: git.siteUrl, tokenConfigured: Boolean(git.token) }] : []),
    ...(wordpress ? [{ id: "wordpress_staging", kind: "wordpress_staging", siteUrl: wordpress.siteUrl, username: wordpress.username, passwordConfigured: Boolean(wordpress.applicationPassword) }] : []),
  ];
};

// Picks the tenant's connector from the vault. git_site wins when both are configured,
// unless `prefer` says otherwise. Returns null when neither is configured.
export const resolveSiteConnector = ({ tenantId, userId, vault, fetchImpl, prefer } = {}) => {
  const ownerId = userId ?? tenantId; if (!ownerId) throw new Error("tenantId or userId is required");
  const order = prefer === "wordpress_staging" ? ["wordpress_staging", "git_site"] : ["git_site", "wordpress_staging"];
  for (const provider of order) {
    const config = readConfig(vault, ownerId, provider); if (!config) continue;
    const connector = provider === "git_site"
      ? new GitSiteConnector({ owner: config.owner, repo: config.repo, token: config.token, defaultBranch: config.defaultBranch, siteUrl: config.siteUrl, ...(fetchImpl ? { fetchImpl } : {}) })
      : Object.assign(new WordPressStagingConnector({ siteUrl: config.siteUrl, username: config.username, applicationPassword: config.applicationPassword, ...(fetchImpl ? { fetchImpl } : {}) }), { kind: "wordpress_staging" });
    return assertSiteConnector(connector);
  }
  return null;
};

export { GitSiteConnector, WordPressStagingConnector };
