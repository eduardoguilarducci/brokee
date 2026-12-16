import assert from "node:assert/strict";
import {
  applyLlmSettingsPatch,
  DEFAULT_LLM_SETTINGS,
  resolveEffectiveLlmConfig,
  toLlmSettingsView,
} from "./modelSettings";

function testResolvePrefersEnv(): void {
  const stored = {
    ...DEFAULT_LLM_SETTINGS,
    apiKey: "sk-stored",
    model: "gpt-4.1",
  };
  const effective = resolveEffectiveLlmConfig(stored, {
    AMOR_LLM_API_KEY: "sk-env",
    AMOR_LLM_MODEL: "grok-4",
    AMOR_LLM_BASE_URL: "https://api.x.ai/v1",
  });
  assert.ok(effective);
  assert.equal(effective!.apiKey, "sk-env");
  assert.equal(effective!.model, "grok-4");
  assert.equal(effective!.baseURL, "https://api.x.ai/v1");
}

function testMissingKey(): void {
  assert.equal(resolveEffectiveLlmConfig({ ...DEFAULT_LLM_SETTINGS, apiKey: "" }, {}), null);
}

function testPatchKeepsKeyWhenOmitted(): void {
  const current = { ...DEFAULT_LLM_SETTINGS, apiKey: "sk-keep" };
  const next = applyLlmSettingsPatch(current, { model: "gpt-4o" });
  assert.equal(next.apiKey, "sk-keep");
  assert.equal(next.model, "gpt-4o");
}

function testPatchClearsKey(): void {
  const current = { ...DEFAULT_LLM_SETTINGS, apiKey: "sk-keep" };
  const next = applyLlmSettingsPatch(current, { apiKey: "" });
  assert.equal(next.apiKey, "");
}

function testViewRedactsKey(): void {
  const view = toLlmSettingsView({
    ...DEFAULT_LLM_SETTINGS,
    apiKey: "sk-abcdefghij",
  });
  assert.equal(view.apiKeySet, true);
  assert.equal(view.apiKeyHint, "••••ghij");
  assert.equal(view.configured, true);
  assert.ok(!JSON.stringify(view).includes("sk-abcdefghij"));
}

testResolvePrefersEnv();
testMissingKey();
testPatchKeepsKeyWhenOmitted();
testPatchClearsKey();
testViewRedactsKey();
console.log("modelSettings.test.ts: ok");
