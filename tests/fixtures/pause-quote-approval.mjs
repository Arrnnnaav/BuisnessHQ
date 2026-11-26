import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CustomerWorkStore } from "../../core/data/customer-work-store.mjs";
import { TenantStore } from "../../core/data/tenant-store.mjs";

const root = process.env.BUSINESSOS_DATA_ROOT;
const originalDecision = CustomerWorkStore.prototype.decideQuote;
CustomerWorkStore.prototype.decideQuote = async function (...args) {
  if (args[2]?.status === "approved") {
    await writeFile(join(root, "quote-waiting"), "ready");
    for (let attempt = 0; ; attempt++) {
      try { await access(join(root, "quote-release")); break; }
      catch { if (attempt >= 500) throw new Error("Synthetic quote barrier timed out"); await new Promise((resolve) => setTimeout(resolve, 10)); }
    }
  }
  return originalDecision.apply(this, args);
};
const originalUpdate = TenantStore.prototype.updateProfile;
TenantStore.prototype.updateProfile = async function (...args) {
  if (args[1]?.legalName === "Changed") await writeFile(join(root, "profile-update-entered"), "ready");
  return originalUpdate.apply(this, args);
};
