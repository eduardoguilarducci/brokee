import {
  HUB_AVATAR_COLOR,
  NAVIGATOR_RESERVED_COLOR,
  normalizeBotList,
  normalizeBotSummary,
  occupiedAgentColors,
  pickNextAgentColor,
  SPECIALIST_AVATAR_COLORS,
  splitMainAndSubBots,
  statusFromAgentUI,
  tintForBotColor,
  isFriendlySpecialistColor,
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

assert(SPECIALIST_AVATAR_COLORS[0] === "orange", "friendly palette starts vivid");
assert(pickNextAgentColor([]) === "orange", "first specialist color");
assert(
  pickNextAgentColor([HUB_AVATAR_COLOR, NAVIGATOR_RESERVED_COLOR]) === "orange",
  "reserved colors do not block first pick",
);
assert(pickNextAgentColor(["orange"]) === "yellow", "skips used color");
assert(isFriendlySpecialistColor("violet"), "violet friendly");
assert(!isFriendlySpecialistColor("red"), "red not friendly");
assert(!isFriendlySpecialistColor("brown"), "brown not friendly");
assert(!isFriendlySpecialistColor("black"), "black not friendly");
assert(
  !([HUB_AVATAR_COLOR, NAVIGATOR_RESERVED_COLOR] as string[]).includes(
    pickNextAgentColor([...SPECIALIST_AVATAR_COLORS]),
  ),
  "exhausted palette still avoids reserved",
);
assert(
  isFriendlySpecialistColor(pickNextAgentColor([...SPECIALIST_AVATAR_COLORS])),
  "overflow stays friendly",
);

const occupied = occupiedAgentColors(
  [
    {
      id: "hub",
      name: "Brokee",
      role: "Brokee hub",
      threadId: null,
      avatarShape: "blob",
      avatarColor: "blue",
    },
    {
      id: "a",
      name: "Reviewer",
      role: "",
      threadId: null,
      avatarShape: "blob",
      avatarColor: "red",
    },
  ],
  "a",
);
assert(occupied.includes("blue") && occupied.includes("cyan"), "reserves hub+nav");
assert(!occupied.includes("red"), "except bot color omitted");

console.log("openBotBots.test.ts OK");
