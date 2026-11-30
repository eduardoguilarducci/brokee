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
assert.ok(buildCrmGatherStages(phone).length >= 6, "has gather stages");

const early = profileAfterStage(phone, ["open_crm", "search_phone"], fixture);
assert.equal(early.loadState, "loading", "profile still loading before customer stage");
assert.equal(early.fullName, undefined, "no name yet");

const mid = profileAfterStage(
  phone,
  ["open_crm", "search_phone", "customer_profile", "policies"],
  fixture,
);
assert.equal(mid.loadState, "partial", "partial after profile+policies");
assert.equal(mid.fullName, "Eduardo Guilar", "name filled");
assert.ok((mid.currentPolicies?.length || 0) > 0, "policies filled");
assert.equal(mid.currentAnnualPremium, undefined, "premium not yet");

const late = profileAfterStage(
  phone,
  ["customer_profile", "policies", "premiums", "quotes", "insights", "done"],
  fixture,
);
assert.equal(late.loadState, "known", "known when done");
assert.equal(late.currentAnnualPremium, 2480, "premium filled");
assert.ok((quotesAfterStage(["quotes"], fixture).length || 0) > 0, "quotes after stage");
assert.ok(insightsAfterStage("call-1", ["insights"], fixture)?.topics.length, "insights topics");

console.log("crmScrapeSimulation.test.ts: ok");
