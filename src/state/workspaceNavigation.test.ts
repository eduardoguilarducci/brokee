import {
  agentWorkspace,
  agentsWorkspace,
  callsWorkspace,
  callWorkspace,
  homeWorkspace,
  isSameWorkspace,
  lessonsWorkspace,
  postCallWorkspace,
  settingsWorkspace,
  suggestWorkspaceOnCallEnd,
  suggestWorkspaceOnCallStart,
} from "./workspaceNavigation";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(homeWorkspace().type === "home", "home workspace");
assert(settingsWorkspace().type === "settings", "settings workspace");
assert(agentsWorkspace().type === "agents", "agents workspace");
assert(isSameWorkspace(agentsWorkspace(), agentsWorkspace()), "same agents");
assert(lessonsWorkspace().type === "lessons", "lessons workspace");
assert(isSameWorkspace(lessonsWorkspace(), lessonsWorkspace()), "same lessons");
assert(callsWorkspace().type === "calls", "calls workspace");
assert(callWorkspace("c1").type === "calls", "legacy callWorkspace → calls");
const agentView = agentWorkspace("b1");
assert(agentView.type === "agent" && agentView.botId === "b1", "agent workspace id");

assert(isSameWorkspace(homeWorkspace(), homeWorkspace()), "home equals home");
assert(!isSameWorkspace(homeWorkspace(), settingsWorkspace()), "home ≠ settings");
assert(isSameWorkspace(callsWorkspace(), callsWorkspace()), "same calls desk");

assert(
  suggestWorkspaceOnCallStart(homeWorkspace(), "call-1", true).type === "calls",
  "suggest calls on start from home",
);
assert(
  suggestWorkspaceOnCallStart(settingsWorkspace(), "call-1", true).type === "calls",
  "suggest calls on start from settings",
);
assert(
  suggestWorkspaceOnCallStart(homeWorkspace(), "call-1", false).type === "home",
  "no suggest when not just started",
);

const staying = suggestWorkspaceOnCallStart(agentWorkspace("bot-x"), "call-1", true);
assert(staying.type === "calls", "call start can leave agent view");

assert(
  suggestWorkspaceOnCallStart(callsWorkspace(), "call-1", true).type === "calls",
  "already on calls stays",
);

assert(
  suggestWorkspaceOnCallEnd(callsWorkspace(), "call-1").type === "calls",
  "call end from calls stays on calls",
);
assert(
  suggestWorkspaceOnCallEnd(homeWorkspace(), "call-1").type === "home",
  "call end while on home does not steal focus",
);
const post = postCallWorkspace("call-1");
assert(post.type === "post_call" && post.sessionId === "call-1", "post_call id");

console.log("workspaceNavigation.test.ts OK");
