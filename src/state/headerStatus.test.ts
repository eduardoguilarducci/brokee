import { headerStatusMessage } from "./headerStatus";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(
  headerStatusMessage({
    backendOK: false,
    callActive: false,
    listening: false,
    busy: false,
    browserNavigating: false,
  }) === "Connection unavailable.",
  "backend down",
);

assert(
  headerStatusMessage({
    backendOK: true,
    callActive: true,
    listening: true,
    busy: true,
    browserNavigating: true,
  }) === "On a call.",
  "call wins",
);

assert(
  headerStatusMessage({
    backendOK: true,
    callActive: false,
    listening: false,
    busy: false,
    browserNavigating: true,
  }) === "Navigating.",
  "navigating",
);

assert(
  headerStatusMessage({
    backendOK: true,
    callActive: false,
    listening: false,
    busy: true,
    browserNavigating: false,
  }) === "Working in the background.",
  "busy",
);

assert(
  headerStatusMessage({
    backendOK: true,
    callActive: false,
    listening: true,
    busy: false,
    browserNavigating: false,
  }) === "Listening.",
  "listening",
);

assert(
  headerStatusMessage({
    backendOK: true,
    callActive: false,
    listening: false,
    busy: false,
    browserNavigating: false,
  }) === "Ready when you are.",
  "ready",
);

console.log("headerStatus.test.ts OK");
