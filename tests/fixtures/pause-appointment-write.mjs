import { access, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CustomerWorkStore } from "../../core/data/customer-work-store.mjs";
import { TenantStore } from "../../core/data/tenant-store.mjs";
const root = process.env.BUSINESSOS_DATA_ROOT;
const originalCreate = CustomerWorkStore.prototype.create;
CustomerWorkStore.prototype.create = async function (...args) {
  if (args[1] === "appointments") {
    await writeFile(join(root, "appointment-waiting"), "ready");
    for (let attempt = 0; ; attempt++) {
      try { await access(join(root, "appointment-release")); break; }
      catch { if (attempt >= 500) throw new Error("Synthetic appointment barrier timed out"); await new Promise((resolve) => setTimeout(resolve, 10)); }
    }
  }
  return originalCreate.apply(this, args);
};
const originalUpdate = TenantStore.prototype.updateProfile;
TenantStore.prototype.updateProfile = async function (...args) {
  if (args[1]?.timezone === "America/New_York") await writeFile(join(root, "profile-update-entered"), "ready");
  return originalUpdate.apply(this, args);
};
