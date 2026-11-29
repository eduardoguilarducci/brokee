import { normalizeE164, parseVoiceeShortcut } from "./voiceeShortcuts";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(normalizeE164("+5511999998888") === "+5511999998888", "e164 passthrough");
assert(normalizeE164("11999998888") === "+5511999998888", "br local → e164");
assert(parseVoiceeShortcut("call +5511999998888")?.kind === "dial", "call e164");
assert(parseVoiceeShortcut("Call Alice")?.kind === "dial", "call contact");
assert(
  (parseVoiceeShortcut("Call Alice") as { to: string }).to === "Alice",
  "contact name",
);
assert(parseVoiceeShortcut("mute")?.kind === "mute", "mute");
assert(parseVoiceeShortcut("unmute")?.kind === "unmute", "unmute");
assert(parseVoiceeShortcut("hang up")?.kind === "hangup", "hangup");
assert(parseVoiceeShortcut("end call")?.kind === "hangup", "end call");
assert(parseVoiceeShortcut("status")?.kind === "status", "status");
assert(parseVoiceeShortcut("open https://example.com") === null, "browser → openbot");
assert(parseVoiceeShortcut("summarize the page and then call Alice") === null, "multi → openbot");

console.log("voiceeShortcuts.test.ts OK");
