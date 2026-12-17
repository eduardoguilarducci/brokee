import assert from "node:assert/strict";
import {
  describeCallEnd,
  formatTalkTime,
  isStaleCallEvent,
  remoteAudioMissing,
} from "./callEnd";

assert.equal(isStaleCallEvent("old", "new"), true);
assert.equal(isStaleCallEvent("same", "same"), false);
assert.equal(isStaleCallEvent(undefined, "new"), false);
assert.equal(isStaleCallEvent("old", undefined), false);

assert.equal(formatTalkTime(18_800), "0:19");
assert.equal(formatTalkTime(65_000), "1:05");

const answered = 1_000_000;
assert.equal(
  describeCallEnd({ eventType: "call.terminated", endedHere: false, answeredAtMs: answered, endedAtMs: answered + 18_800 }),
  "The other side hung up after 0:19.",
);
assert.equal(
  describeCallEnd({ eventType: "call.terminated", endedHere: true, answeredAtMs: answered, endedAtMs: answered + 40_000 }),
  "You ended the call.",
);
assert.equal(
  describeCallEnd({ eventType: "call.terminated", endedHere: false, answeredAtMs: null, endedAtMs: answered }),
  "The call ended before it was answered.",
);
assert.equal(
  describeCallEnd({ eventType: "call.failed", endedHere: false, answeredAtMs: null, endedAtMs: answered, reason: "403" }),
  "Call failed: 403",
);

assert.equal(remoteAudioMissing(0, answered, answered + 5_000), false);
assert.equal(remoteAudioMissing(0, answered, answered + 6_000), true);
assert.equal(remoteAudioMissing(12, answered, answered + 60_000), false);
assert.equal(remoteAudioMissing(0, null, answered + 60_000), false);
assert.equal(remoteAudioMissing(undefined, answered, answered + 60_000), false);

console.log("callEnd tests passed");
