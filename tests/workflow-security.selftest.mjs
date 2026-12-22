import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const workflowRoot = resolve(".github/workflows");
const workflowFiles = readdirSync(workflowRoot).filter((name) => /\.ya?ml$/i.test(name));
assert.ok(workflowFiles.length > 0, "at least one GitHub Actions workflow must be tracked");

let actionCount = 0;
for (const name of workflowFiles) {
  const workflow = readFileSync(resolve(workflowRoot, name), "utf8");
  assert.doesNotMatch(workflow, /^\s*pull_request_target\s*:/m, `${name} must not execute privileged code from pull requests`);
  assert.match(workflow, /^permissions:\s*\r?\n\s+contents:\s*read\s*$/m, `${name} must default to read-only repository contents`);
  for (const match of workflow.matchAll(/^\s*(?:-\s*)?uses:\s*([^\s#]+)/gm)) {
    actionCount += 1;
    const reference = match[1];
    if (reference.startsWith("./")) continue;
    assert.match(reference, /^[^@\s]+@[a-f0-9]{40}$/, `${name} action must use a full immutable commit SHA: ${reference}`);
  }
}

assert.ok(actionCount > 0, "workflow security check must inspect external actions");
console.log(`workflow security self-test passed (${actionCount} immutable action references)`);
