import { crmPageScript } from "./pageAgent";
import { profileFromResult, snapshotFromResult, startingSnapshot, timingLine } from "./crmLookupState";
import type { LookupResult } from "./lookupRunner";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

// The page agent is injected as source text: it must stay valid, self-contained JS.
for (const op of ["probe", "record", "nav"] as const) {
  const src = crmPageScript({ op });
  new Function(src); // throws on a syntax error
  assert(!/\brequire\(|\bimport\(/.test(src), `${op}: no module loading in page script`);
}

const steps = [
  { id: "open_crm" as const, label: "Open your CRM", state: "done" as const, ms: 3 },
  { id: "search" as const, label: "Search by phone or name", state: "done" as const, ms: 56 },
  { id: "match" as const, label: "Match the caller", state: "done" as const, ms: 0 },
  { id: "open_record" as const, label: "Open the record", state: "done" as const, ms: 70 },
  { id: "read_record" as const, label: "Read the record", state: "done" as const, ms: 290 },
];
const found: LookupResult = {
  status: "found",
  basis: "phone",
  candidate: { ref: "r1", title: "Andre Baptiste", text: "", phones: ["305-555-0117"], score: 100, phoneMatch: "exact", nameMatch: "none" },
  record: {
    name: "Andre Baptiste",
    url: "https://crm.example.test/contacts/c-17",
    phone: "305-555-0117",
    email: "andre@example.com",
    address: "204 Sample St, Homestead, FL 33030",
    dateOfBirth: "06/03/1957",
    fields: [
      { label: "Type", value: "Customer" },
      { label: "Most recent note", value: "Wants us to shop other carriers." },
    ],
    excerpt: "",
  },
  steps,
  totalMs: 420,
  recipe: null,
  query: "305-555-0117",
};

const p = profileFromResult("+13055550117", found);
assert(p.loadState === "known" && p.fullName === "Andre Baptiste", "profile from record");
assert(p.recordUrl === "https://crm.example.test/contacts/c-17", "record url kept");
assert(p.phoneNumber === "(305) 555-0117", "phone formatted for US");
assert(p.notes?.includes("Wants us to shop") && p.notes.includes("06/03/1957"), "notes from the CRM only");
assert(p.crmSummary === "Homestead, FL · Customer", `card summary from the record: ${p.crmSummary}`);
assert(p.crmNote === "Wants us to shop other carriers.", "pinned note is the CRM's own note");
assert(Array.isArray(p.crmFields) && p.crmFields.length === 0, "no extra lines invented");

const nf: LookupResult = { status: "not_found", tried: ["305-555-0117"], steps, totalMs: 900, recipe: null, query: null };
assert(profileFromResult("+13055550117", nf).loadState === "unknown", "not found → unknown, nothing invented");
assert(profileFromResult("+13055550117", nf).fullName === null, "no name invented");

const start = startingSnapshot({ callId: "c1", lookupId: "c1:1", phone: "+13055550117", crmUrl: "https://www.crm.example.test/app" });
assert(start.crmHost === "crm.example.test" && start.status === "running", "starting snapshot");
const snap = snapshotFromResult(start, { ...found, crmUrl: "https://crm.example.test/" });
assert(snap.status === "found" && snap.name === "Andre Baptiste" && snap.basis === "phone", "found snapshot");
assert(timingLine(found).includes("420 ms") && timingLine(found).includes("search by phone or name 56 ms"), "timing line");

console.log("crmLookupState.test.ts OK");
