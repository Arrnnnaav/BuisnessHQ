import pg from "pg";
import { randomUUID, createHash } from "node:crypto";

const { Pool } = pg;

async function seedDatabase() {
  const connectionString = process.env.DATABASE_URL ?? "postgres://businessos:businessos@localhost:5432/businessos";
  const pool = new Pool({ connectionString, max: 5 });

  try {
    console.log("Seeding database with demo data...");

    // Create demo user
    const userId = randomUUID();
    const password = "demo-password-123";
    const salt = createHash("sha256").update("demo-salt").digest("hex").slice(0, 32);
    const passwordHash = createHash("sha256").update(password + salt).digest("hex");

    await pool.query(`
      INSERT INTO users (id, email, name, password_hash, salt)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (email) DO UPDATE SET name = EXCLUDED.name
    `, [userId, "demo@businessos.local", "ABizCreator Demo Owner", passwordHash, salt]);

    // Create demo tenant
    await pool.query(`
      INSERT INTO tenants (owner_id, profile, environment, external_writes_enabled, ai_mode)
      VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (owner_id) DO UPDATE SET profile = EXCLUDED.profile
    `, [
      userId,
      JSON.stringify({
        businessName: "ABizCreator Demo",
        legalName: "ABizCreator Demo Workspace",
        industry: "Printing and creative services",
        description: "A Jaipur printing, design and digital services business used for safe BusinessOS staging.",
        website: "https://demo.example.com",
        phone: "+91 90000 00000",
        whatsapp: "+91 90000 00000",
        address: "Demo Address, Vaishali Nagar",
        city: "Jaipur",
        state: "Rajasthan",
        country: "India",
        postalCode: "302021",
        serviceAreas: ["Jaipur", "Vaishali Nagar"],
        goals: ["Increase qualified printing enquiries", "Improve local SEO visibility", "Reduce quote response time"],
        aiMode: "balanced",
        localModel: "qwen3:4b-instruct",
        environment: "demo",
        externalWritesEnabled: false,
        approvalPolicy: {
          autonomous: ["research", "draft", "audit"],
          approvalRequired: ["publish", "price-change", "financial", "negative-review"],
          ownerOnly: ["legal", "credentials", "brand-voice"]
        }
      }),
      "demo",
      false,
      "balanced"
    ]);

    // Demo catalog items
    const catalogItems = [
      { sku: "BRO-100", name: "A4 Brochure Printing", description: "Full-colour brochure printing with multiple paper and finish options.", category: "Brochures", price: 1200, cost: 700, currency: "INR", unit: "100 copies", attributes: { size: "A4", finish: "matte" } },
      { sku: "CAR-250", name: "Premium Visiting Cards", description: "Premium business cards for Jaipur companies.", category: "Business Cards", price: 900, cost: 460, currency: "INR", unit: "250 cards", attributes: { gsm: 350, finish: "matte" } },
      { sku: "CAT-050", name: "Product Catalog Printing", description: "Bound product catalog design and printing.", category: "Catalogs", price: 6500, cost: 4100, currency: "INR", unit: "50 copies", attributes: { pages: 24 } }
    ];

    for (const item of catalogItems) {
      await pool.query(`
        INSERT INTO catalog_items (owner_id, sku, name, description, category, price, cost, currency, unit, attributes, active, source)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
        ON CONFLICT (owner_id, sku) DO UPDATE SET
          name = EXCLUDED.name,
          description = EXCLUDED.description,
          category = EXCLUDED.category,
          price = EXCLUDED.price,
          cost = EXCLUDED.cost,
          currency = EXCLUDED.currency,
          unit = EXCLUDED.unit,
          attributes = EXCLUDED.attributes,
          updated_at = NOW()
      `, [userId, item.sku, item.name, item.description, item.category, item.price, item.cost, item.currency, item.unit, JSON.stringify(item.attributes), true, "demo seed"]);
    }

    // Demo workbook
    await pool.query(`
      INSERT INTO workbooks (owner_id, data)
      VALUES ($1, $2)
      ON CONFLICT (owner_id) DO UPDATE SET data = EXCLUDED.data
    `, [userId, JSON.stringify({ columns: [], rows: catalogItems.map(i => ({ cells: i })), merges: [] })]);

    // Company Brain seed records
    const brainRecords = [
      { type: "fact", key: "primary_location", value: "Jaipur, Rajasthan", source: "owner onboarding", confidence: 1, status: "verified", tags: ["location"] },
      { type: "policy", key: "urgent_delivery", value: "Requires owner confirmation before promising", source: "owner rule", confidence: 1, status: "verified", tags: ["policy"] },
      { type: "learning", key: "project_content", value: "Real project posts outperform generic promotional graphics", source: "growth memory", confidence: 0.82, status: "suggested", tags: ["learning"] }
    ];

    for (const record of brainRecords) {
      await pool.query(`
        INSERT INTO brain_records (tenant_id, type, key, value, source, confidence, status, tags, evidence, valid_from)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT DO NOTHING
      `, [userId, record.type, record.key, record.value, record.source, record.confidence, record.status, record.tags, "[]", new Date().toISOString()]);
    }

    // Brain skills
    await pool.query(`
      INSERT INTO brain_skills (tenant_id, name, description, required_context, guardrails, steps)
      VALUES ($1, $2, $3, $4, $5, $6)
      ON CONFLICT DO NOTHING
    `, [
      userId,
      "CREATE_PRINT_QUOTE",
      "Create a print quote with validated pricing",
      ["catalog item", "customer"],
      ["never invent price", "large discount requires owner", "rush delivery requires confirmation"],
      [
        "validate inputs",
        "calculate cost",
        "apply margin",
        "check customer tier",
        "generate quote",
        "evaluate risk",
        "request approval if needed",
        "send",
        "schedule follow-up"
      ]
    ]);

    // Navigation entries (from plugin lifecycle)
    const navEntries = [
      { tenant_id: userId, plugin_id: "catalog", title: "Products & Services Catalog", icon: "▦", route: "/apps/catalog", category: "business", version: "1.0.0", state: "enabled", order: 1 },
      { tenant_id: userId, plugin_id: "seo", title: "SEO Workspace", icon: "⌕", route: "/apps/seo", category: "growth", version: "1.0.0", state: "enabled", order: 2 },
      { tenant_id: userId, plugin_id: "pricing", title: "Pricing Staging", icon: "₹", route: "/apps/pricing", category: "business", version: "1.0.0", state: "enabled", order: 3 },
    ];

    for (const entry of navEntries) {
      await pool.query(`
        INSERT INTO plugin_installations (tenant_id, plugin_id, version, state, capabilities, permissions, installed_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (tenant_id, plugin_id) DO UPDATE SET state = EXCLUDED.state, version = EXCLUDED.version
      `, [entry.tenant_id, entry.plugin_id, entry.version, entry.state, "[]", "[]", new Date().toISOString()]);
    }

    // First-party packages
    const packages = [
      { type: "agent", id: "email-operations", version: "1.0.0", capabilities: ["email.send", "email.read", "email.draft"], skills: ["email-curation"] },
      { type: "agent", id: "seo-growth", version: "1.0.0", capabilities: ["seo.audit", "seo.propose", "seo.publish-staging"], skills: ["seo-opportunity-review"] },
      { type: "agent", id: "meta-ads-team", version: "1.0.0", capabilities: ["meta_ads.research", "meta_ads.copy", "meta_ads.creative", "meta_ads.campaign.plan", "meta_ads.optimize", "meta_ads.attribution", "meta_ads.report", "meta_ads.client.thread"], skills: ["meta-ads-strategy", "meta-ads-safety"] },
      { type: "skill", id: "email-curation", version: "1.0.0", capabilities: ["email.curate"] },
      { type: "skill", id: "seo-opportunity-review", version: "1.0.0", capabilities: ["seo.review"] },
      { type: "skill", id: "meta-ads-strategy", version: "1.0.0", capabilities: ["meta_ads.strategy"] },
      { type: "skill", id: "meta-ads-safety", version: "1.0.0", capabilities: ["meta_ads.safety"] },
      { type: "mcp", id: "email-connector", version: "1.0.0", capabilities: ["email.send"], connector: "email" },
    ];

    for (const pkg of packages) {
      const key = `${pkg.type}:${pkg.id}@${pkg.version}`;
      const digest = createHash("sha256").update(JSON.stringify(pkg)).digest("hex");
      await pool.query(`
        INSERT INTO plugin_registry_plugins (id, name, description, category, publisher, visibility, status)
        VALUES ($1, $2, $3, $4, $5, $6, $7)
        ON CONFLICT (id) DO UPDATE SET name = EXCLUDED.name
      `, [pkg.id, pkg.id, `${pkg.type} package`, pkg.type, "GhostCursor", "public", "published"]);

      await pool.query(`
        INSERT INTO plugin_registry_versions (plugin_id, version, channel, capabilities, permissions, dependencies, files, checksum)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        ON CONFLICT (plugin_id, version) DO NOTHING
      `, [pkg.id, pkg.version, "stable", JSON.stringify(pkg.capabilities), "[]", "[]", "{}", digest]);
    }

    console.log("Database seeding completed successfully.");
  } finally {
    await pool.end();
  }
}

seedDatabase().catch(err => {
  console.error("Seeding failed:", err);
  process.exit(1);
});