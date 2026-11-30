import { formatOpenBotError, looksLikeAuthFailure } from "./openbotErrors";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const auth = formatOpenBotError(
  "failed to refresh available models: unexpected status 401 Unauthorized: Encountered invalidated oauth token for user",
);
assert(auth.includes("codex login"), "maps 401 to login hint");
assert(looksLikeAuthFailure(auth), "auth flag");

assert(
  formatOpenBotError("something else failed").includes("something else"),
  "passthrough",
);

console.log("openbotErrors.test.ts OK");
