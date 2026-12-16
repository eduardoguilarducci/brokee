import assert from "node:assert/strict";
import {
  clearAllTranscriptPartials,
  clearTranscriptPartial,
  getTranscriptPartials,
  mergeTranscriptLines,
  setTranscriptPartial,
} from "./transcriptPartialsStore";

clearAllTranscriptPartials();

setTranscriptPartial({
  key: "partial-TX",
  direction: "TX",
  text: "hi",
  final: false,
});
assert.equal(getTranscriptPartials().TX?.text, "hi");

setTranscriptPartial({
  key: "partial-TX",
  direction: "TX",
  text: "hi",
  final: false,
});
assert.equal(Object.keys(getTranscriptPartials()).length, 1);

const finals = [
  {
    key: "final-1",
    direction: "RX",
    text: "hello",
    final: true,
  },
  {
    key: "stale-partial",
    direction: "TX",
    text: "old",
    final: false,
  },
];
const merged = mergeTranscriptLines(finals, Object.values(getTranscriptPartials()));
assert.equal(merged.length, 2);
assert.equal(merged[0]?.key, "final-1");
assert.equal(merged[1]?.text, "hi");

clearTranscriptPartial("TX");
assert.equal(Object.keys(getTranscriptPartials()).length, 0);

console.log("transcriptPartialsStore.test.ts: ok");
