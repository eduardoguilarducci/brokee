import {
  NAVIGATOR_ID,
  appendExecutionLog,
  createNavigatorAgent,
  hubResultFromExecutor,
  mergeExecutionToolbar,
  withExecutionStatus,
} from "./executionAgents";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const nav = createNavigatorAgent(1);
assert(nav.id === NAVIGATOR_ID, "navigator id");
assert(nav.status === "idle", "starts idle until a task activates it");
assert(nav.avatarColor === "cyan", "navigator teal/cyan distinct from hub blue");
assert(createNavigatorAgent(1, "running").status === "running", "can start running");

const logged = appendExecutionLog(nav, "system", "Opening example.com", 2);
assert(logged.log.length === 1 && logged.log[0]!.text.includes("example"), "log entry");

const done = withExecutionStatus(logged, "completed", 3);
assert(done.status === "completed", "completed");

const merged = mergeExecutionToolbar([done], [
  { id: "bot-x", name: "Other", role: "", threadId: null, avatarShape: "blob", avatarColor: "orange" },
]);
assert(merged[0]?.id === NAVIGATOR_ID, "executor first");
assert(merged.length === 2, "subs after");

const pinned = mergeExecutionToolbar([], [
  { id: "bot-y", name: "Other", role: "", threadId: null, avatarShape: "blob", avatarColor: "yellow" },
]);
assert(pinned[0]?.id === NAVIGATOR_ID, "navigator pinned when executors empty");
assert(pinned.length === 2, "pinned nav + openbot sub");

assert(
  hubResultFromExecutor(done, "  Found 3 results.  ") === "Found 3 results.",
  "hub result trim",
);

console.log("executionAgents.test.ts OK");
