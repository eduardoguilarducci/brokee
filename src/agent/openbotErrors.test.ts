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

const writer = formatOpenBotError(
  "Failed to create session: thread-store conflict: thread abc already has an active writer",
);
assert(writer.toLowerCase().includes("fresh session"), "maps writer conflict");

console.log("openbotErrors.test.ts OK");
