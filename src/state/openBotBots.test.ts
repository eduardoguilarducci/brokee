import {
  normalizeBotList,
  normalizeBotSummary,
  splitMainAndSubBots,
  statusFromAgentUI,
  tintForBotColor,
} from "./openBotBots";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(normalizeBotSummary(null) === null, "null bot");
assert(normalizeBotSummary({}) === null, "missing id");

const bot = normalizeBotSummary({
  id: "bot-1",
  name: "Navigator",
  role: "Browse",
  avatarColor: "orange",
  avatarShape: "blob",
  threadId: "t1",
});
assert(bot?.name === "Navigator", "name");
assert(bot?.avatarColor === "orange", "color");
assert(tintForBotColor("orange").includes("agent-tint-orange"), "tint token");

const listed = normalizeBotList([
  { id: "main", name: "Brokee", avatarColor: "blue" },
  { id: "sub", name: "Searcher", avatarColor: "green" },
  { id: "bad" },
]);
assert(listed.length === 3, "normalize list length");

const { main, subs } = splitMainAndSubBots(listed, "main");
assert(main?.id === "main", "main bot");
assert(subs.length === 2 && subs.every((b) => b.id !== "main"), "subs exclude main");

assert(
  statusFromAgentUI("thinking", true, "turn", "main", "main") === "running",
  "running status",
);
assert(
  statusFromAgentUI("error", false, null, "main", "main") === "failed",
  "failed status",
);
assert(
  statusFromAgentUI("thinking", true, "turn", "main", "other") === "idle",
  "other bot stays idle",
);

console.log("openBotBots.test.ts OK");
