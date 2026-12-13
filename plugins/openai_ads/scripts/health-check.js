#!/usr/bin/env node
import { access, constants } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = resolve(fileURLToPath(new URL(".", import.meta.url)));
const pluginRoot = resolve(__dirname, "..");

async function healthCheck() {
  const requiredFiles = [
    "manifest.json",
    "agents/team.json",
    "agents/contracts.json",
    "skills/strategy.json",
    "skills/safety.json",
    "workflows/closed-loop.json",
    "agents/openai-ads-orchestrator.mjs",
    "agents/openai-ads-strategist.mjs",
    "agents/openai-ads-copywriter.mjs",
    "agents/openai-ads-creative-director.mjs",
    "agents/openai-ads-media-buyer.mjs",
    "agents/openai-ads-optimizer.mjs",
    "agents/openai-ads-analyst.mjs",
    "agents/openai-ads-account-manager.mjs"
  ];

  console.log("Running OpenAI Ads plugin health check...");

  let allOk = true;
  for (const file of requiredFiles) {
    const fullPath = resolve(pluginRoot, file);
    try {
      await access(fullPath, constants.R_OK);
      console.log(`  ✓ ${file}`);
    } catch {
      console.log(`  ✗ ${file} (MISSING)`);
      allOk = false;
    }
  }

  // Check integrations
  const integrationFiles = [
    "../../integrations/openai_ads/client.mjs",
    "../../integrations/openai_ads/webhook.mjs"
  ];

  for (const file of integrationFiles) {
    const fullPath = resolve(pluginRoot, file);
    try {
      await access(fullPath, constants.R_OK);
      console.log(`  ✓ ${file}`);
    } catch {
      console.log(`  ✗ ${file} (MISSING)`);
      allOk = false;
    }
  }

  if (allOk) {
    console.log("\n✅ OpenAI Ads plugin health check PASSED");
    process.exit(0);
  } else {
    console.log("\n❌ OpenAI Ads plugin health check FAILED");
    process.exit(1);
  }
}

healthCheck();
