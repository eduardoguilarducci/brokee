import {
  presentToolbarBot,
  rematchSpecialistColors,
  toolbarCaption,
  toolbarMonogram,
  toolbarShapeFor,
} from "./toolbarPresentation";
import { HUB_AVATAR_COLOR, NAVIGATOR_RESERVED_COLOR } from "./openBotBots";
import { NAVIGATOR_ID } from "./executionAgents";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

assert(toolbarCaption("Brokee") === "Brokee", "hub caption");
assert(toolbarCaption("Brokee Navigator", { navigator: true }) === "Navigator", "nav caption");
assert(toolbarCaption("Quote Scout") === "Quoter", "quote → quoter");
assert(toolbarCaption("Renewal Specialist") === "Renewer", "renewal → renewer");
assert(toolbarCaption("Reviewer") === "Reviewer", "short name");
assert(toolbarCaption("Supercalifragilistic") === "Superca…", "long single word");

assert(toolbarMonogram("Quote Scout") === "QS", "two word monogram");
assert(toolbarMonogram("Reviewer") === "RE", "single word monogram");
assert(toolbarMonogram("A") === "A", "tiny");

const rematched = rematchSpecialistColors(
  [
    {
      id: "hub",
      name: "Brokee",
      role: "Brokee hub",
      threadId: null,
      avatarShape: "blob",
      avatarColor: "green",
    },
    {
      id: "a",
      name: "Reviewer",
      role: "",
      threadId: null,
      avatarShape: "blob",
      avatarColor: "red",
    },
    {
      id: "b",
      name: "Quote Scout",
      role: "",
      threadId: null,
      avatarShape: "blob",
      avatarColor: "red",
    },
    {
      id: NAVIGATOR_ID,
      name: "Brokee Navigator",
      role: "Browser",
      threadId: null,
      avatarShape: "blob",
      avatarColor: "blue",
    },
  ],
  "hub",
);

assert(rematched[0]?.avatarColor === HUB_AVATAR_COLOR, "hub forced blue");
assert(rematched[1]?.avatarColor === "orange", "heavy red → friendly");
assert(rematched[2]?.avatarColor === "yellow", "second specialist friendly + unique");
assert(rematched[3]?.avatarColor === NAVIGATOR_RESERVED_COLOR, "nav cyan");
assert(
  String(rematched[1]?.avatarColor) !== String(rematched[2]?.avatarColor),
  "specialists unique",
);

const home = presentToolbarBot(rematched[0]!, { home: true });
assert(home.variant === "face" && home.caption === "Brokee" && home.shape === "blob", "home present");
const nav = presentToolbarBot(rematched[3]!);
assert(nav.variant === "face" && nav.caption === "Navigator" && nav.shape === "cloud", "nav present");
const scout = presentToolbarBot(rematched[2]!);
assert(scout.variant === "face" && scout.caption === "Quoter" && scout.shape === "teardrop", "scout present");
const renewer = presentToolbarBot({
  id: "r",
  name: "Renewal Specialist",
  role: "",
  threadId: null,
  avatarShape: "blob",
  avatarColor: "orange",
});
assert(renewer.caption === "Renewer" && renewer.shape === "wedge", "renewer present");
assert(
  toolbarShapeFor({
    id: "rev",
    name: "Reviewer",
    role: "",
    threadId: null,
    avatarShape: "blob",
    avatarColor: "red",
  }) === "hex",
  "reviewer hex",
);

console.log("toolbarPresentation.test.ts OK");
