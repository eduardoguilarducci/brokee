import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { AmorStore } from "./amorStore";
import { heardChanges, heardMentions, heardFollowUp, draftCallNote } from "../src/crm/callChanges";
import type { CallCapture } from "../src/memory/types";
import type { CrmRecordSummary } from "../src/crm/lookupRunner";

const root = mkdtempSync(join(tmpdir(), "amor-store-"));
const store = new AmorStore(root);

const record: CrmRecordSummary = {
  name: "Andre Baptiste",
  url: "https://crm.example.com/contacts/c-17",
  phone: "(305) 555-0117",
  email: "andre.b@example.com",
  address: "204 Sample St, Homestead, FL 33030",
  dateOfBirth: "06/03/1957",
  fields: [
    { label: "Phone", value: "(305) 555-0117" },
    { label: "Email", value: "andre.b@example.com" },
    { label: "Address", value: "204 Sample St, Homestead, FL 33030" },
    { label: "Date of birth", value: "06/03/1957" },
  ],
  excerpt: "",
};
const turns = [
  ["TX", "Hi Andre, how can I help?"],
  ["RX", "We just moved to 4410 Palm Avenue, Miami, and I bought a 2022 Honda Civic."],
  ["TX", "What's the ZIP at the new place?"],
  ["RX", "It's 33137."],
  ["RX", "Progressive offered me $1,840 for six months."],
  ["TX", "I'll send you a new quote by Friday."],
].map(([direction, text]) => ({ direction, text }));
const changes = heardChanges(record, turns);
const mentions = heardMentions(turns);
const followUp = heardFollowUp(turns, mentions, new Date(2026, 11, 17));

const capture: CallCapture = {
  callId: "call-abc/1",
  startedAt: "2026-12-17T19:00:00.000Z",
  endedAt: "2026-12-17T19:04:12.000Z",
  durationSec: 252,
  direction: "outbound",
  phone: "+13055550117",
  customer: { name: "Andre Baptiste", crmRecordUrl: record.url },
  crmHost: "crm.example.com",
  crmRecord: record,
  transcript: turns.map((t, i) => ({ at: i * 10, speaker: t.direction === "TX" ? "broker" : "customer", text: t.text })),
  heardChanges: changes,
  mentions,
};

// 1. The call is kept, with its transcript, CRM record and what was heard.
const r1 = store.recordCall(capture);
assert.ok(r1.customerId?.startsWith("andre-baptiste-"), `customer id ${r1.customerId}`);
assert.ok(r1.dir.includes(join("calls", "2026", "12", "17", "call-abc_1")), r1.dir);
for (const f of ["call.json", "transcript.json", "crm-before.json", "facts.jsonl"]) assert.ok(existsSync(join(r1.dir, f)), f);
assert.ok(existsSync(join(root, "README.md")), "readme");
const facts = readFileSync(join(r1.dir, "facts.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l));
assert.ok(facts.some((f) => f.kind === "change" && f.value === "4410 Palm Avenue, Miami, FL 33137"), "heard change");
assert.ok(facts.some((f) => f.kind === "vehicle"), "vehicle mention");

// Recording again (e.g. after a restart) doesn't duplicate anything.
store.recordCall(capture);
assert.equal(readFileSync(join(r1.dir, "facts.jsonl"), "utf8").trim().split("\n").length, facts.length, "no duplicate facts");
let p = store.readProfile(r1.customerId!)!;
assert.equal(p.calls.length, 1, "one call");
assert.equal(p.facts.address.value, "204 Sample St, Homestead, FL 33030", "CRM address before save");
assert.equal(p.facts.address.source, "crm");
assert.equal(store.quotes(p.id).length, 1, "quote file");
assert.equal(store.quotes(p.id)[0].carrier, "Progressive");

// 2. The broker saved: the new address becomes the fact, with the words it came from.
const note = draftCallNote({ customerName: "Andre Baptiste", when: new Date(2026, 11, 17), durationLabel: "4:12", changes, mentions, followUp });
const r2 = store.saveOutcome({
  callId: "call-abc/1",
  kind: "update_record",
  savedAt: "2026-12-17T19:05:00.000Z",
  customer: { name: "Andre Baptiste", crmRecordUrl: record.url },
  changes,
  note,
  followUp,
  mentions,
  crm: { fields: { status: "done" }, note: { status: "done" }, task: { status: "not_found" } },
});
assert.equal(r2.customerId, r1.customerId);
assert.ok(existsSync(join(r1.dir, "save.json")), "save.json");
p = store.readProfile(r1.customerId!)!;
assert.equal(p.facts.address.value, "4410 Palm Avenue, Miami, FL 33137");
assert.equal(p.facts.address.source, "call");
assert.ok(p.facts.address.quote?.includes("Palm Avenue"));
assert.equal(p.followUps.length, 1);
assert.equal(p.followUps[0].inCrm, false, "task not in CRM");
assert.equal(p.vehicles.length, 1, "vehicle not duplicated by the save");
assert.equal(store.quotes(p.id).length, 1, "quote not duplicated by the save");
const types = store.timeline(p.id).map((e) => e.type);
assert.deepEqual([...types].sort(), ["call", "crm_update", "follow_up", "mention", "mention", "note", "quote"].sort(), types.join(","));

// 3. memory.md reads well and the context finds the customer by phone or CRM link.
const ctx = store.customerContext({ phone: "(305) 555-0117" })!;
assert.equal(ctx.customerId, p.id);
assert.ok(ctx.memory.startsWith("# Andre Baptiste"), ctx.memory);
assert.ok(ctx.memory.includes("Address: 4410 Palm Avenue, Miami, FL 33137 (call"), ctx.memory);
assert.ok(ctx.memory.includes("Progressive $1,840 / 6 months"), ctx.memory);
assert.ok(ctx.memory.includes("Open follow-ups"), ctx.memory);
assert.equal(ctx.openFollowUps[0].due, "2026-12-18");
assert.ok(store.customerContext({ crmRecordUrl: record.url }));

// 4. Households: same phone, other name → another customer.
const r3 = store.recordCall({ ...capture, callId: "call-2", customer: { name: "Marie Baptiste", crmRecordUrl: "https://crm.example.com/contacts/c-18" }, crmRecord: null, heardChanges: [], mentions: [] });
assert.notEqual(r3.customerId, r1.customerId, "household member is someone else");
assert.equal(store.customerContext({ phone: "+13055550117", name: "Marie Baptiste" })?.customerId, r3.customerId);

// 5. A caller nobody knows: the call is kept, no customer is invented.
const r4 = store.recordCall({ ...capture, callId: "call-3", phone: "+15125550199", customer: { name: null, crmRecordUrl: null }, crmRecord: null, heardChanges: [], mentions: [] });
assert.equal(r4.customerId, null);
assert.ok(existsSync(join(r4.dir, "transcript.json")));
// …and becomes one when the broker creates them as a new client.
const r5 = store.saveOutcome({
  callId: "call-3",
  kind: "new_client",
  savedAt: "2026-12-17T19:20:00.000Z",
  customer: { name: "Jordan Reed", crmRecordUrl: "https://crm.example.com/contacts/c-99" },
  changes: [],
  note: null,
  followUp: null,
  mentions: [],
  crm: null,
  createdFields: [{ label: "Email", value: "jordan.reed@example.com" }, { label: "ZIP code", value: "78704" }],
});
const jr = store.readProfile(r5.customerId!)!;
assert.equal(jr.name, "Jordan Reed");
assert.equal(jr.facts.email.value, "jordan.reed@example.com");
assert.equal(jr.facts.zip.source, "broker");
assert.equal(readdirSync(join(root, "customers")).length, 3);

console.log("amorStore.test.ts: ok");
