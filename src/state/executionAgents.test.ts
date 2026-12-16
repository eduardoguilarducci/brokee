import {
  LESSONS_ID,
  NAVIGATOR_ID,
  appendExecutionLog,
  createLessonsAgent,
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

const lessons = createLessonsAgent(1);
assert(lessons.id === LESSONS_ID, "lessons id");
assert(lessons.avatarColor === "magenta", "lessons magenta reserved");

const logged = appendExecutionLog(nav, "system", "Opening example.com", 2);
assert(logged.log.length === 1 && logged.log[0]!.text.includes("example"), "log entry");

const done = withExecutionStatus(logged, "completed", 3);
assert(done.status === "completed", "completed");

const merged = mergeExecutionToolbar([done, createLessonsAgent(1, "idle")], [
  { id: "bot-x", name: "Other", role: "", threadId: null, avatarShape: "blob", avatarColor: "orange" },
]);
assert(merged[0]?.id === NAVIGATOR_ID, "navigator first");
assert(merged[1]?.id === LESSONS_ID, "lessons second");
assert(merged.length === 3, "subs after");

const pinned = mergeExecutionToolbar([], [
  { id: "bot-y", name: "Other", role: "", threadId: null, avatarShape: "blob", avatarColor: "yellow" },
]);
assert(pinned[0]?.id === NAVIGATOR_ID, "navigator pinned when executors empty");
assert(pinned[1]?.id === LESSONS_ID, "lessons pinned when executors empty");
assert(pinned.length === 3, "pinned nav + lessons + openbot sub");

assert(
  hubResultFromExecutor(done, "  Found 3 results.  ") === "Found 3 results.",
  "hub result trim",
);

console.log("executionAgents.test.ts OK");
