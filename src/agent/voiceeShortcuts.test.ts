import { normalizeE164, parseVoiceeShortcut } from "./voiceeShortcuts";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(normalizeE164("+5511999998888") === "+5511999998888", "e164 passthrough");
assert(normalizeE164("5125550142") === "+15125550142", "us 10-digit → +1");
assert(normalizeE164("(512) 555-0142") === "+15125550142", "us formatted → +1");
assert(normalizeE164("1 512 555 0142") === "+15125550142", "us with trunk 1 → +1");
assert(normalizeE164("011 55 11 99999 8888") === "+5511999998888", "us intl prefix 011");
assert(normalizeE164("5511999998888") === "+5511999998888", "explicit country code kept");
assert(parseVoiceeShortcut("call 305-555-0117")?.kind === "dial", "call us number");
assert(
  (parseVoiceeShortcut("call 305-555-0117") as { to: string }).to === "+13055550117",
  "call us number → +1",
);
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
