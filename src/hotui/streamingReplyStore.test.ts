import assert from "node:assert/strict";
import {
  appendStreamingReply,
  clearStreamingReply,
  getStreamingReply,
  setStreamingReply,
  subscribeStreamingReply,
} from "./streamingReplyStore";

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

clearStreamingReply();

let notifies = 0;
const unsub = subscribeStreamingReply(() => {
  notifies += 1;
});

appendStreamingReply("");
assert.equal(getStreamingReply().active, false, "empty chunk is a no-op");

appendStreamingReply("Hel");
assert.equal(getStreamingReply().text, "Hel", "first chunk publishes immediately");
assert.equal(getStreamingReply().active, true);
assert.equal(getStreamingReply().source, "main");
assert.ok(notifies >= 1);

appendStreamingReply("lo");
await wait(80);
assert.equal(getStreamingReply().text, "Hello", "follow-up chunk publishes after throttle");

setStreamingReply("Hello");
const afterSame = notifies;
setStreamingReply("Hello");
assert.equal(notifies, afterSame, "identical snapshot does not notify");

setStreamingReply("Opening the site", "navigator");
assert.equal(getStreamingReply().source, "navigator");
assert.equal(getStreamingReply().text, "Opening the site");

appendStreamingReply(" now", "navigator");
await wait(80);
assert.equal(getStreamingReply().text, "Opening the site now");

appendStreamingReply("other", "main");
assert.equal(getStreamingReply().text, "other");
assert.equal(getStreamingReply().source, "main");

clearStreamingReply();
assert.equal(getStreamingReply().active, false);
assert.equal(getStreamingReply().text, "");
const afterClear = notifies;
clearStreamingReply();
assert.equal(notifies, afterClear, "second clear does not notify");

unsub();
console.log("streamingReplyStore.test.ts: ok");
