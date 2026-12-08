import { classifyHubIntent, seedBrowserUrlForIntent } from "./intentRouting";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(classifyHubIntent("open https://example.com") === "navigation", "open url");
assert(classifyHubIntent("navigate to google calendar") === "navigation", "navigate calendar");
assert(classifyHubIntent("open gmail") === "navigation", "gmail");
assert(classifyHubIntent("check my unread emails") === "navigation", "unread emails");
assert(classifyHubIntent("How many unread emails do I have?") === "navigation", "how many unread");
assert(classifyHubIntent("verificar minha caixa de entrada") === "navigation", "pt inbox");
assert(classifyHubIntent("Call Alice") === "telephony", "call");
assert(
  classifyHubIntent("Can u navigate to globo.com and tell me the main headline?") ===
    "navigation",
  "bare domain navigate",
);
assert(classifyHubIntent("navigate to globo.com") === "navigation", "navigate bare");
assert(classifyHubIntent("navegue em cursor.com") === "navigation", "pt navigate bare");
assert(classifyHubIntent("open cursor.com") === "navigation", "open bare");

// Generic / knowledge questions stay on Brokee — never spawn Navigator.
assert(classifyHubIntent("what is the weather") === "general", "general weather");
assert(classifyHubIntent("search for insurance quotes") === "general", "general search");
assert(classifyHubIntent("look up renewal tips") === "general", "general look up");
assert(classifyHubIntent("como funciona um seguro residencial?") === "general", "pt general");
assert(classifyHubIntent("me explica cobertura e franquia") === "general", "pt explain");
assert(classifyHubIntent("verificar se a renovação vale a pena") === "general", "pt verify no web");
assert(classifyHubIntent("globo.com is a news site") === "general", "domain without browse verb");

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
assert(
  seedBrowserUrlForIntent("Can u navigate to globo.com and tell me the main headline?") ===
    "https://globo.com",
  "seed bare domain",
);
assert(
  seedBrowserUrlForIntent("navegue em cursor.com") === "https://cursor.com",
  "seed pt bare",
);
assert(seedBrowserUrlForIntent("what is the weather") === null, "no seed general");
assert(seedBrowserUrlForIntent("search for insurance quotes") === null, "no seed search");

console.log("intentRouting.test.ts OK");
