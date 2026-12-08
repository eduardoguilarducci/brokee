import {
  FLOAT_WINDOW,
  nextPresentation,
  windowSizeFor,
  type PresentationState,
} from "./presentation";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

const states: PresentationState[] = ["idle", "listening", "call", "browser_overlay", "post_call"];

for (const state of states) {
  const size = windowSizeFor(state, { panelOpen: true });
  assert(size.width >= 320, `${state} width too small`);
  assert(size.height >= 360, `${state} height too small for interactive controls`);
}

assert(
  windowSizeFor("idle", { panelOpen: true }).width === 650,
  "Brokee idle panel width 650",
);
assert(
  windowSizeFor("idle", { panelOpen: true }).height === 960,
  "Brokee idle panel height 960",
);
assert(
  windowSizeFor("listening", { panelOpen: true }).height === 960,
  "listening uses shell height",
);
assert(
  windowSizeFor("browser_overlay", { panelOpen: true }).height === 960,
  "browser overlay keeps shell height off-call (no resize blink)",
);
assert(
  windowSizeFor("browser_overlay", { panelOpen: true, callActive: true }).height ===
    windowSizeFor("call", { panelOpen: true }).height,
  "browser overlay keeps call height on-call (no focus resize blink)",
);

assert(
  windowSizeFor("idle", { panelOpen: false }).width === FLOAT_WINDOW.width,
  "collapsed idle is float width",
);
assert(
  windowSizeFor("idle", { panelOpen: false }).height === FLOAT_WINDOW.height,
  "collapsed idle is float height",
);
assert(
  windowSizeFor("browser_overlay", { panelOpen: false }).width === FLOAT_WINDOW.width,
  "collapsed non-idle also floats",
);

assert(
  nextPresentation({
    current: "idle",
    callActive: false,
    callTerminal: false,
    listening: true,
    browserVisible: false,
    dismissPostCall: false,
  }) === "listening",
  "idle + listening → listening",
);

assert(
  nextPresentation({
    current: "listening",
    callActive: true,
    callTerminal: false,
    listening: true,
    browserVisible: false,
    dismissPostCall: false,
  }) === "call",
  "listening + call → call",
);

assert(
  nextPresentation({
    current: "call",
    callActive: true,
    callTerminal: false,
    listening: false,
    browserVisible: true,
    dismissPostCall: false,
  }) === "call",
  "call + revealed browser stays call (no overlay resize blink)",
);

assert(
  nextPresentation({
    current: "call",
    callActive: true,
    callTerminal: false,
    listening: false,
    browserVisible: false,
    dismissPostCall: false,
  }) === "call",
  "call + hidden browser stays call",
);

assert(
  nextPresentation({
    current: "idle",
    callActive: false,
    callTerminal: false,
    listening: false,
    browserVisible: false,
    dismissPostCall: false,
  }) === "idle",
  "hidden browser does not steal idle",
);

assert(
  nextPresentation({
    current: "idle",
    callActive: false,
    callTerminal: false,
    listening: false,
    browserVisible: true,
    dismissPostCall: false,
  }) === "browser_overlay",
  "revealed browser → overlay",
);

assert(
  nextPresentation({
    current: "call",
    callActive: false,
    callTerminal: true,
    listening: false,
    browserVisible: false,
    dismissPostCall: false,
  }) === "call",
  "call end keeps call presentation",
);

assert(
  nextPresentation({
    current: "post_call",
    callActive: false,
    callTerminal: false,
    listening: false,
    browserVisible: false,
    dismissPostCall: true,
  }) === "idle",
  "dismiss post_call → idle",
);

console.log("presentation.test.ts OK");
