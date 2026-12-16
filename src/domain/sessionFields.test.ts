import assert from "node:assert/strict";
import { agentWorkspace, homeWorkspace } from "../state/workspaceNavigation";
import { chromeStore } from "../chrome/chromeStore";
import { domainStore } from "./domainStore";
import {
  getChrome,
  getDomain,
  patchDomain,
  setBotStatusOverrides,
  setChrome,
  setDomain,
} from "./sessionFields";
import { NAVIGATOR_ID } from "../state/executionAgents";

const baseCall = {
  id: "c1",
  destination: "+15551212",
  callerId: "+15551212",
  direction: "OUTBOUND",
  state: "ESTABLISHED",
  muted: false,
  transcription: true,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

assert.equal(getDomain().navigatorAgent?.id, NAVIGATOR_ID, "navigator is derived at init");
assert.equal(getDomain().callActive, false);

let ticks = 0;
const unsub = domainStore.subscribe(() => {
  ticks += 1;
});
const chat = getDomain().chat;
setDomain("chat", chat);
assert.equal(ticks, 0, "Object.is skip");

setDomain("busy", (prev) => !prev);
assert.equal(getDomain().busy, true);
setDomain("busy", false);
assert.equal(getDomain().busy, false);

patchDomain({ error: "x", speakReplies: true });
assert.equal(getDomain().error, "x");
assert.equal(getDomain().speakReplies, true);
patchDomain({ error: "x" });
assert.equal(getDomain().error, "x");

setDomain("mainBotId", "hub");
setChrome("workspace", agentWorkspace("specialist"));
assert.equal(getDomain().commandTargetBotId, "specialist");
setChrome("workspace", (prev) => (prev.type === "agent" ? homeWorkspace() : prev));
assert.equal(getChrome().workspace.type, "home");
assert.equal(getDomain().commandTargetBotId, "hub");

let seenActive: boolean | null = null;
const unsubCall = domainStore.subscribe(() => {
  seenActive = getDomain().callActive;
});
setDomain("call", baseCall);
assert.equal(getDomain().callActive, true);
assert.equal(seenActive, true, "subscribers see derived callActive");
assert.equal(getChrome().presentation, "call");

setDomain("durationStartMs", null);
setDomain("call", (prev) => {
  setDomain("durationStartMs", 50);
  return prev ? { ...prev, muted: true } : prev;
});
assert.equal(getDomain().call?.muted, true);
assert.equal(getDomain().durationStartMs, 50);
assert.equal(getDomain().callActive, true);

setDomain("call", (prev) => (prev ? { ...prev, state: "TERMINATED" } : prev));
assert.equal(getDomain().callActive, false);

setBotStatusOverrides({ hub: "running" });
assert.equal(getDomain().botStatuses.hub, "running");
setBotStatusOverrides((prev) => ({ ...prev, hub: "running" }));
assert.equal(getDomain().botStatuses.hub, "running");

unsub();
unsubCall();
chromeStore.getState();

console.log("sessionFields.test.ts: ok");
