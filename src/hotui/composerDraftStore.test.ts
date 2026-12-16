import assert from "node:assert/strict";
import {
  clearComposerDraft,
  getComposerDraft,
  setComposerDraft,
  subscribeComposerDraft,
} from "./composerDraftStore";

clearComposerDraft();
assert.equal(getComposerDraft(), "");

let notifies = 0;
const unsub = subscribeComposerDraft(() => {
  notifies += 1;
});

setComposerDraft("hello");
assert.equal(getComposerDraft(), "hello");
assert.equal(notifies, 1);

setComposerDraft("hello");
assert.equal(notifies, 1, "identical draft must not notify");

setComposerDraft("world");
assert.equal(getComposerDraft(), "world");
assert.equal(notifies, 2);

clearComposerDraft();
assert.equal(getComposerDraft(), "");
assert.equal(notifies, 3);

unsub();
setComposerDraft("after");
assert.equal(notifies, 3, "unsubscribed listener must stay quiet");
clearComposerDraft();

console.log("composerDraftStore.test.ts: ok");
