import assert from "node:assert/strict";
import {
  DEMO_INTAKE_URL,
  buildIntakeNavPrompt,
  extractBrokerQuoteNumber,
} from "./brokerForm";

const prompt = buildIntakeNavPrompt({
  targetUrl: DEMO_INTAKE_URL,
  fullName: "Eduardo Guilar",
  dateOfBirth: "1990-05-15",
  phoneNumber: "+5511998959898",
  notes: "Prefers weekday evenings.",
});
assert.ok(prompt.includes(DEMO_INTAKE_URL), "prompt includes intake url");
assert.ok(prompt.includes("Eduardo Guilar"), "prompt includes name");
assert.ok(/PREMISE — Brokee Navigator/i.test(prompt), "includes automation premise");
assert.ok(/≤15 seconds|15 seconds/i.test(prompt), "premise has 15s budget");
assert.ok(/max 1 snapshot/i.test(prompt), "premise caps snapshots");
assert.ok(/never invent/i.test(prompt), "prompt forbids inventing quote");
assert.ok(/clear|start over|draft/i.test(prompt), "prompt handles draft/resume dialogs");
assert.ok(/Submit|Enviar/i.test(prompt), "prompt requires submit");

assert.equal(
  extractBrokerQuoteNumber("Your quote number is #12AB122-22\nSubmitted."),
  "#12AB122-22",
);
assert.equal(
  extractBrokerQuoteNumber("Quote number: QM-9981-44"),
  "#QM-9981-44",
);
assert.equal(
  extractBrokerQuoteNumber("new quote received: #12AB122-22"),
  "#12AB122-22",
);
assert.equal(extractBrokerQuoteNumber("no code here"), null);
assert.equal(extractBrokerQuoteNumber("NONE\nSubmitted."), null);

console.log("brokerForm.test.ts: ok");
