import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { TaskStore } from "../core/tasks/task-store.mjs";

const root = await mkdtemp(join(tmpdir(), "businessos-task-durability-"));
try {
  const stateFile = join(root, "tasks.json"), store = new TaskStore({ stateFile }); await store.load();
  const created = await Promise.all(Array.from({ length: 20 }, (_, index) => store.create("a", { title: `Task ${index}` })));
  assert.equal(store.list("a").length, 20); assert.deepEqual(store.list("b"), []);
  created[0].title = "Mutated"; const returned = store.list("a"); returned[0].title = "Also mutated";
  assert.equal(store.list("a")[0].title.startsWith("Task"), true);
  await assert.rejects(store.setStatus("b", created[0].id, "done"), /not found/);
  await assert.rejects(store.remove("b", created[0].id), /not found/);
  await store.setStatus("a", created[0].id, "done");
  const restored = new TaskStore({ stateFile }); await restored.load(); assert.deepEqual(restored.list("a"), store.list("a"));
  const before = await readFile(stateFile, "utf8"), beforeMemory = store.list("a");
  const blocked = join(root, "parent-file"); await writeFile(blocked, "keep"); store.stateFile = join(blocked, "tasks.json");
  await assert.rejects(store.create("a", { title: "Unsaved" }));
  await assert.rejects(store.setStatus("a", created[1].id, "done"));
  await assert.rejects(store.remove("a", created[1].id));
  assert.deepEqual(store.list("a"), beforeMemory); assert.equal(await readFile(stateFile, "utf8"), before);
  store.stateFile = stateFile; await store.remove("a", created[1].id); assert.equal(store.list("a").length, 19);
  const dated = await store.create("a", { title: "Calendar task", dueAt: "2026-11-06T18:29:59.000Z", dueDate: "2026-11-06" });
  await assert.rejects(store.create("a", { title: "Bad date", dueAt: "2026-02-28T12:00:00Z", dueDate: "2026-02-30" }), /due date/);
  await assert.rejects(store.create("a", { title: "Missing instant", dueDate: "2026-11-06" }), /due date/);
  const beforeInvalid = await readFile(stateFile, "utf8");
  for (const input of [{ dueAt: 42 }, { dueAt: "invalid" }, { detail: { bad: true } }, { source: [] }, { pluginId: {} }]) {
    await assert.rejects(store.create("a", { title: "Invalid task", ...input }), /invalid task/i);
    assert.equal(await readFile(stateFile, "utf8"), beforeInvalid);
  }
  const afterDateRestart = new TaskStore({ stateFile }); await afterDateRestart.load();
  assert.equal(afterDateRestart.list("a").find((item) => item.id === dated.id).dueDate, "2026-11-06");
  const now = new Date("2026-11-06T18:30:00Z");
  assert.equal(afterDateRestart.dueCount("a", { now, timeZone: "Asia/Kolkata" }), 1, "the selected day has ended in Kolkata");
  assert.equal(afterDateRestart.dueCount("a", { now, timeZone: "America/Los_Angeles" }), 0, "the selected day is still in progress in Los Angeles");
  await afterDateRestart.create("legacy", { title: "Legacy timestamp", dueAt: "2026-11-06T18:29:59.000Z" });
  assert.equal(afterDateRestart.dueCount("legacy", { now, timeZone: "America/Los_Angeles" }), 1, "older tasks retain timestamp-based due counts");
  await afterDateRestart.create("order", { title: "Earlier calendar day", dueDate: "2026-11-05", dueAt: "2026-11-06T11:59:59Z" });
  await afterDateRestart.create("order", { title: "Later calendar day", dueDate: "2026-11-06", dueAt: "2026-11-06T09:59:59Z" });
  assert.deepEqual(afterDateRestart.list("order").map((task) => task.title), ["Earlier calendar day", "Later calendar day"]);
  await afterDateRestart.create("instants", { title: "Later instant", dueAt: "2026-11-06T10:00:00+05:30" });
  await afterDateRestart.create("instants", { title: "Earlier instant", dueAt: "2026-11-06T03:00:00Z" });
  await afterDateRestart.create("instants", { title: "No due date" });
  assert.deepEqual(afterDateRestart.list("instants").map((task) => task.title), ["Earlier instant", "Later instant", "No due date"]);
  assert.equal(afterDateRestart.dueCount("instants", { now: "2026-11-06T05:00:00Z", timeZone: "UTC" }), 2, "timestamp offsets are compared as instants");
  const ensured = await Promise.all(Array.from({ length: 10 }, () => afterDateRestart.ensure("a", { dedupeKey: "receivables:overdue:invoice-1:2026-11", title: "Follow up invoice", dueDate: "2026-11-06", dueAt: "2026-11-06T09:00:00Z", source: "receivables" })));
  assert.equal(new Set(ensured.map((task) => task.id)).size, 1, "concurrent overdue reminders are idempotent");
  assert.equal(afterDateRestart.list("a").filter((task) => task.dedupeKey === "receivables:overdue:invoice-1:2026-11").length, 1);
  assert.throws(() => afterDateRestart.dueCount("a", { now: "invalid" }), /current time/);
  console.log("task durability self-test passed (concurrency, ownership, returned snapshots, failed writes and restart)");
} finally { await rm(root, { recursive: true, force: true }); }
