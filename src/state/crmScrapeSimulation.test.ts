import assert from "node:assert/strict";
import {
  buildCrmGatherStages,
  fixtureForPhone,
  insightsAfterStage,
  profileAfterStage,
  quotesAfterStage,
} from "./crmScrapeSimulation";

const phone = "+5511998959898";
const fixture = fixtureForPhone(phone);

assert.equal(fixture.profile.fullName, "Eduardo Guilar", "mobile fixture name");
assert.ok(buildCrmGatherStages(phone, fixture).length >= 6, "has gather stages");

const early = profileAfterStage(phone, ["open_form", "fill_name"], fixture);
assert.equal(early.loadState, "partial", "partial after name");
assert.equal(early.fullName, "Eduardo Guilar", "name filled");
assert.equal(early.brokerQuoteNumber, undefined, "no quote before confirmation");

const mid = profileAfterStage(
  phone,
  ["open_form", "fill_name", "fill_fields", "fill_phone"],
  fixture,
);
assert.ok((mid.currentPolicies?.length || 0) > 0, "policies filled");
assert.equal(mid.currentAnnualPremium, undefined, "premium not yet");

const quote = "#12AB122-22";
const late = profileAfterStage(
  phone,
  ["fill_name", "fill_phone", "submit_form", "read_quote", "done"],
  fixture,
  quote,
);
assert.equal(late.loadState, "known", "known when done");
assert.equal(late.currentAnnualPremium, 2480, "premium filled");
assert.equal(late.brokerQuoteNumber, quote, "confirmation quote attached");
assert.ok((quotesAfterStage(["read_quote"], fixture).length || 0) > 0, "quotes after stage");
assert.ok(insightsAfterStage("call-1", ["read_quote"], fixture)?.topics.length, "insights topics");

console.log("crmScrapeSimulation.test.ts: ok");
