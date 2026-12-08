import assert from "node:assert/strict";
import {
  BROWSER_AUTOMATION_PREMISE,
  withBrowserAutomationPremise,
} from "./browserAutomationPremise";

assert.ok(/≤15 seconds|15 seconds/i.test(BROWSER_AUTOMATION_PREMISE), "15s budget");
assert.ok(/max 1 snapshot/i.test(BROWSER_AUTOMATION_PREMISE), "snapshot budget");
assert.ok(/Clear form|Start over/i.test(BROWSER_AUTOMATION_PREMISE), "draft clear");
assert.ok(/Never invent/i.test(BROWSER_AUTOMATION_PREMISE), "no invent");

const wrapped = withBrowserAutomationPremise("Open example.com and click Login");
assert.ok(wrapped.startsWith("PREMISE — Brokee Navigator"), "premise first");
assert.ok(wrapped.includes("Open example.com and click Login"), "task kept");

const once = withBrowserAutomationPremise(wrapped);
assert.equal(once, wrapped, "idempotent wrap");

console.log("browserAutomationPremise.test.ts: ok");
