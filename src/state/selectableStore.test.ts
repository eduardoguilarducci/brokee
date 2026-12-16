import assert from "node:assert/strict";
import { createSelectableStore } from "./selectableStore";

const store = createSelectableStore({ a: 1, b: "x" });
let ticks = 0;
const unsub = store.subscribe(() => {
  ticks += 1;
});

store.sync({ a: 1 });
assert.equal(ticks, 0, "identical sync must not notify");

store.sync({ a: 2 });
assert.equal(store.getState().a, 2);
assert.equal(ticks, 1);

store.sync({ b: "y" });
assert.equal(store.getState().b, "y");
assert.equal(ticks, 2);

store.replace({ a: 2, b: "y" });
assert.equal(ticks, 2, "identical replace must not notify");

store.replace({ a: 3, b: "y" });
assert.equal(ticks, 3);

unsub();
store.sync({ a: 4 });
assert.equal(ticks, 3);

console.log("selectableStore.test.ts: ok");
