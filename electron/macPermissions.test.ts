/**
 * Computer-use readiness helper smoke.
 */
import assert from "node:assert/strict";
import { computerUseReady } from "./computerUseReady";

assert.equal(computerUseReady({ screenRecording: true, accessibility: true }), true);
assert.equal(computerUseReady({ screenRecording: false, accessibility: true }), false);
assert.equal(computerUseReady({ screenRecording: true, accessibility: false }), false);

console.log("macPermissions.test.ts: ok");
