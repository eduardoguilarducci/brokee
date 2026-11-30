import { classifyHubIntent, seedBrowserUrlForIntent } from "./intentRouting";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(classifyHubIntent("open https://example.com") === "navigation", "open url");
assert(classifyHubIntent("navigate to google") === "navigation", "navigate");
assert(classifyHubIntent("search for insurance quotes") === "navigation", "search");
assert(classifyHubIntent("check my unread emails") === "navigation", "unread emails");
assert(classifyHubIntent("How many unread emails do I have?") === "navigation", "how many unread");
assert(classifyHubIntent("verificar minha caixa de entrada") === "navigation", "pt inbox");
assert(classifyHubIntent("open gmail") === "navigation", "gmail");
assert(classifyHubIntent("Call Alice") === "telephony", "call");
assert(classifyHubIntent("what is the weather") === "general", "general");

assert(
  seedBrowserUrlForIntent("check my unread emails") === "https://mail.google.com/",
  "seed gmail",
);
assert(
  seedBrowserUrlForIntent("open https://example.com/path") === "https://example.com/path",
  "seed explicit",
);
assert(
  seedBrowserUrlForIntent("open www.globo.com and summarize") === "https://www.globo.com",
  "seed www",
);
assert(seedBrowserUrlForIntent("what is the weather") === null, "no seed general");

console.log("intentRouting.test.ts OK");
