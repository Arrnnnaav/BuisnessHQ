const RISK_ORDER = { low: 0, medium: 1, high: 2, critical: 3 };
const HARD_DENIED_CAPABILITIES = new Set(["wordpress.production.publish", "wordpress.page.delete", "site.git.force_push", "site.file.outside_manifest"]);

// Git-site capabilities (spec R7). Their risk and approval rule are fixed here, so a caller
// cannot downgrade a production merge by passing a lower `risk`. Every one of them is an
// external write and is blocked while the tenant's global write switch is off.
// `site.git.pr.rollback` is the one exception to the kill switch: it only closes a
// BusinessOS-owned PR / deletes its bos/ branch, or opens (never merges) a revert PR, so it
// can always be used to back out.
const SITE_CAPABILITIES = Object.freeze({
  "site.git.pr.create": Object.freeze({ risk: "medium", requiresApproval: true, killSwitch: true }),
  "site.preview.deploy": Object.freeze({ risk: "low", requiresApproval: false, killSwitch: true }),
  "site.production.merge": Object.freeze({ risk: "high", requiresApproval: true, killSwitch: true }),
  "site.git.pr.rollback": Object.freeze({ risk: "medium", requiresApproval: false, killSwitch: false }),
});

export class PolicyEngine {
  constructor({ approvalRisk = "high" } = {}) {
    if (!Object.hasOwn(RISK_ORDER, approvalRisk)) throw new Error("Invalid approval risk threshold");
    this.approvalRisk = approvalRisk;
  }

  evaluate(action) {
    if (HARD_DENIED_CAPABILITIES.has(action.capability)) return { allowed: false, requiresApproval: false, risk: "critical", reason: `Capability '${action.capability}' is hard-disabled` };
    const site = SITE_CAPABILITIES[action.capability];
    if (site) return this.evaluateSite(action, site);
    if (String(action.capability ?? "").startsWith("site.")) return { allowed: false, requiresApproval: false, risk: "critical", reason: `Unknown site capability '${action.capability}' is denied` };
    const risk = action.risk ?? "high";
    if (!Object.hasOwn(RISK_ORDER, risk)) return { allowed: false, requiresApproval: false, risk: "critical", reason: "Unknown risk level is denied" };
    const requiresApproval = RISK_ORDER[risk] >= RISK_ORDER[this.approvalRisk];
    return {
      allowed: action.allowed !== false,
      requiresApproval,
      risk,
      reason: requiresApproval
        ? `Risk level '${risk}' requires owner approval`
        : "Action is within the automatic execution threshold",
    };
  }

  // The kill switch is the tenant's `externalWritesEnabled` flag (PUT /api/safety). Site
  // writes need it to be explicitly true; absent counts as off.
  evaluateSite(action, site) {
    if (site.killSwitch && action.externalWritesEnabled !== true) return { allowed: false, requiresApproval: false, risk: site.risk, reason: `Capability '${action.capability}' is blocked by the global external-write switch` };
    if (action.allowed === false) return { allowed: false, requiresApproval: false, risk: site.risk, reason: `Capability '${action.capability}' was not allowed by the caller` };
    return { allowed: true, requiresApproval: site.requiresApproval, risk: site.risk, reason: site.requiresApproval ? `Capability '${action.capability}' requires owner approval` : "Action is within the automatic execution threshold" };
  }

  // Execution-time re-check: an approval can outlive a kill switch that was turned on
  // afterwards, so every site write asks again right before it touches GitHub.
  assertSiteWrite({ capability, externalWritesEnabled }) {
    if (HARD_DENIED_CAPABILITIES.has(capability)) throw Object.assign(new Error(`Capability '${capability}' is hard-disabled`), { code: capability });
    const site = SITE_CAPABILITIES[capability];
    if (!site) throw Object.assign(new Error(`Unknown site capability '${capability}'`), { code: "site.capability.unknown" });
    if (site.killSwitch && externalWritesEnabled !== true) throw Object.assign(new Error("External writes are switched off (kill switch). Turn them on in Safety to continue."), { code: "site.kill_switch" });
    return true;
  }
}

export { HARD_DENIED_CAPABILITIES, SITE_CAPABILITIES };
