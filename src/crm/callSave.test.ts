import assert from "node:assert/strict";
import { afterSave, buildCallSave, canSaveCall, editChange, saveRequest, setNote, setTask, toggleChange } from "./callSave";
import type { CrmRecordSummary } from "./lookupRunner";

const record: CrmRecordSummary = {
  name: "Andre Baptiste",
  url: "https://crm.example.com/contacts/c-17",
  phone: "(305) 555-0117",
  email: "andre.b@example.com",
  address: "204 Sample St, Homestead, FL 33030",
  dateOfBirth: null,
  fields: [{ label: "Address", value: "204 Sample St, Homestead, FL 33030" }],
  excerpt: "",
};
const turns = [
  ["RX", "We just moved to 4410 Palm Avenue, Miami."],
  ["TX", "What's the ZIP?"],
  ["RX", "33137"],
  ["TX", "I'll email you the new declarations page tomorrow."],
].map(([direction, text]) => ({ direction, text }));

let d = buildCallSave({ callId: "c1", record, turns, endedAt: new Date(2026, 11, 17, 16, 30), durationSec: 95 });
assert.equal(d.changes.length, 1);
assert.equal(d.task?.title, "Email the customer the new declarations page");
assert.equal(d.task?.due, "2026-12-18");
assert.ok(d.note.startsWith("Call with Andre Baptiste on Dec 17, 2026 (1:35)."), d.note);
assert.ok(d.note.includes("Updated: Address → 4410 Palm Avenue, Miami, FL 33137."), d.note);
assert.ok(canSaveCall(d));

// Unticking a change rebuilds the note (date and duration kept).
const key = d.changes[0].key;
d = toggleChange(d, key);
assert.ok(!d.note.includes("Updated:"), d.note);
assert.ok(d.note.startsWith("Call with Andre Baptiste on Dec 17, 2026 (1:35)."), d.note);
assert.equal(saveRequest(d).changes.length, 0);

// Editing a value ticks it again; the broker's value is written.
d = editChange(d, key, "4410 Palm Ave, Miami, FL 33137");
assert.equal(saveRequest(d).changes[0].value, "4410 Palm Ave, Miami, FL 33137");
assert.equal(d.changes[0].source, "edited");

// Turning the task off removes it from the note and from the save.
d = setTask(d, d.task, false);
assert.equal(saveRequest(d).task, null);
assert.ok(!d.note.includes("Follow-up"), d.note);
d = setTask(d, d.task, true);

// Once the broker edits the note, ticks no longer rewrite it.
d = setNote(d, "Moved. Send dec page.");
d = toggleChange(d, key);
assert.equal(d.note, "Moved. Send dec page.");
d = toggleChange(d, key);

// A partial failure keeps what saved; the retry sends only the rest.
d = afterSave({ ...d, status: "saving" }, {
  fields: { status: "done", written: ["Address"] },
  task: { status: "not_found", message: "No task button" },
  note: { status: "failed", message: "Couldn't find the Save button." },
  record: null,
  ms: 10,
});
assert.equal(d.status, "failed");
const retry = saveRequest(d);
assert.equal(retry.changes.length, 0, "fields not written twice");
assert.equal(retry.note, "Moved. Send dec page.");
assert.ok(retry.task, "task tried again (not found isn't done)");
d = afterSave({ ...d, status: "saving" }, { fields: { status: "skipped", written: [] }, task: { status: "not_found" }, note: { status: "done" }, record: null, ms: 5 });
assert.equal(d.status, "saved");
assert.deepEqual(d.results.map((r) => `${r.part}:${r.status}`), ["fields:done", "task:not_found", "note:done"]);
assert.ok(!canSaveCall(d), "saved is final");

console.log("callSave.test.ts: ok");
