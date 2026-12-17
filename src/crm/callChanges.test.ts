import assert from "node:assert/strict";
import { draftCallNote, dueFrom, heardChanges, heardFollowUp, heardMentions, joinAddress, splitAddress } from "./callChanges";
import type { CrmRecordSummary } from "./lookupRunner";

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
  ["TX", "Hi Andre, this is Sam from Oak Street Insurance. How can I help?"],
  ["RX", "Hi Sam. We just moved to 4410 Palm Avenue, Miami, and I bought a 2022 Honda Civic."],
  ["TX", "Congratulations! What's the ZIP at the new place?"],
  ["RX", "It's three three one three seven."],
  ["TX", "Can you confirm your date of birth?"],
  ["RX", "June third, nineteen fifty seven."],
  ["TX", "And what did Progressive quote you?"],
  ["RX", "Progressive offered me $1,840 for six months."],
  ["RX", "Also my daughter Emma just got her license."],
  ["TX", "I'll send you a new quote with the Civic and Emma by Friday."],
  ["RX", "Perfect, thanks."],
].map(([direction, text]) => ({ direction, text }));

// Address parts
assert.deepEqual(splitAddress("204 Sample St, Homestead, FL 33030"), { street: "204 Sample St", city: "Homestead", state: "FL", zip: "33030" });
assert.equal(joinAddress({ street: "1 A St", city: "Miami", state: "FL", zip: "33137" }), "1 A St, Miami, FL 33137");

// Changes: one combined address change, the confirmed birth date is not a change.
const changes = heardChanges(record, turns);
assert.equal(changes.length, 1, `one change: ${JSON.stringify(changes)}`);
assert.equal(changes[0].label, "Address");
assert.equal(changes[0].crmValue, "204 Sample St, Homestead, FL 33030");
assert.equal(changes[0].value, "4410 Palm Avenue, Miami, FL 33137");
assert.ok(changes[0].include, "address ticked");
assert.ok(changes[0].quote?.includes("4410 Palm Avenue"), "keeps the customer's words");

// Same street said with a different spelling is not a change.
const same = heardChanges(record, [
  { direction: "TX", text: "What's your address?" },
  { direction: "RX", text: "204 Sample Street, Homestead." },
]);
assert.equal(same.length, 0, `same address: ${JSON.stringify(same)}`);

// Separate fields + a new email + a different birth date (unticked).
const split: CrmRecordSummary = {
  ...record,
  email: null,
  address: null,
  fields: [
    { label: "Street", value: "204 Sample St" },
    { label: "City", value: "Homestead" },
    { label: "ZIP", value: "33030" },
    { label: "DOB", value: "1957-06-03" },
  ],
};
const c2 = heardChanges(split, [
  { direction: "TX", text: "What's the best email for you?" },
  { direction: "RX", text: "andre dot baptiste at gmail dot com" },
  { direction: "TX", text: "And your date of birth?" },
  { direction: "RX", text: "June fourth, nineteen fifty seven." },
  { direction: "TX", text: "What's the ZIP code?" },
  { direction: "RX", text: "It's 33137" },
]);
const by = Object.fromEntries(c2.map((c) => [c.slot, c]));
assert.equal(by.email?.value, "andre.baptiste@gmail.com");
assert.equal(by.email?.crmValue, null);
assert.equal(by.zip?.label, "ZIP");
assert.equal(by.zip?.value, "33137");
assert.equal(by.dob?.include, false, "birth date starts unticked");
assert.ok(by.dob?.caution);
assert.ok(!by.street && !by.city, "nothing said about street or city");

// Mentions
const mentions = heardMentions(turns);
const kinds = mentions.map((m) => `${m.kind}:${m.text}`);
assert.ok(kinds.includes("vehicle:2022 Honda Civic (new)"), kinds.join(" | "));
assert.ok(kinds.includes("driver:Daughter may need to be added as a driver"), kinds.join(" | "));
assert.ok(kinds.includes("quote:Progressive $1,840 / 6 months"), kinds.join(" | "));
assert.ok(kinds.includes("life_event:Moved"), kinds.join(" | "));
const q = mentions.find((m) => m.kind === "quote")!;
assert.equal(q.data?.carrier, "Progressive");
assert.equal(q.data?.premium, "1840");

// Follow-up: Thursday Dec 17, 2026 → Friday Dec 18
const today = new Date(2026, 11, 17);
const fu = heardFollowUp(turns, mentions, today);
assert.deepEqual(fu, { title: "Send the customer a new quote with the Civic and Emma", due: "2026-12-18" });
assert.equal(dueFrom("call me next week", today), "2026-12-24");
assert.equal(dueFrom("tomorrow works", today), "2026-12-18");
assert.equal(dueFrom("whenever", today), null);

// Note
const note = draftCallNote({ customerName: "Andre Baptiste", when: today, durationLabel: "4:12", changes, mentions, followUp: fu });
assert.ok(note.startsWith("Call with Andre Baptiste on Dec 17, 2026 (4:12)."), note);
assert.ok(note.includes("Address → 4410 Palm Avenue, Miami, FL 33137"), note);
assert.ok(note.includes("Vehicles: 2022 Honda Civic (new)"), note);
assert.ok(note.includes("Follow-up: Send the customer a new quote with the Civic and Emma by Fri, Dec 18."), note);

// Nothing said → nothing proposed
assert.equal(heardChanges(record, [{ direction: "RX", text: "Just checking on my renewal." }]).length, 0);
assert.equal(heardFollowUp([{ direction: "RX", text: "ok bye" }], [], today), null);

console.log("callChanges.test.ts: ok");
