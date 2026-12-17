import { digitRuns, extractHeard, spokenDate, spokenEmail } from "./heardFields";
import {
  applyHeard,
  canSave,
  draftFromForm,
  draftName,
  editDraftField,
  matchOption,
  missingRequired,
  slotOf,
  startingDraft,
  valuesForCrm,
  type CrmFormField,
} from "./newContact";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}
const eq = (a: unknown, b: unknown, msg: string) => assert(JSON.stringify(a) === JSON.stringify(b), `${msg}: ${JSON.stringify(a)} !== ${JSON.stringify(b)}`);

// ——— slots from labels (no CRM-specific list) ———
eq(slotOf("First name *"), "first_name", "first");
eq(slotOf("Surname"), "last_name", "surname");
eq(slotOf("Client name"), "full_name", "full");
eq(slotOf("Mobile phone"), "phone", "phone");
eq(slotOf("E-mail address"), "email", "email before address");
eq(slotOf("Date of birth"), "dob", "dob");
eq(slotOf("ZIP code"), "zip", "zip");
eq(slotOf("Street address"), "street", "street");
eq(slotOf("Line of business"), "line", "lob");
eq(slotOf("Occupation"), "other", "other");

// ——— spoken values ———
eq(digitRuns("It's seven eight seven zero four."), ["78704"], "spoken zip");
eq(digitRuns("78 704"), ["78704"], "split digits");
eq(spokenDate("May fourteenth, nineteen ninety."), "May 14, 1990", "spoken date");
eq(spokenDate("I was born on March 9th 1981"), "March 9, 1981", "written date");
eq(spokenDate("the twenty first of June? no, June twenty first, two thousand five"), "June 21, 2005", "2005");
eq(spokenDate("It's 03/09/1981"), "March 9, 1981", "numeric date");
eq(spokenDate("nineteen eighty one, July second"), null, "year before month is not guessed");
eq(spokenEmail("Jordan dot Reed at example dot com."), "jordan.reed@example.com", "spoken email");
eq(spokenEmail("it's maria.lopez@Example.com"), "maria.lopez@example.com", "literal email");
eq(spokenEmail("I'm at home right now"), null, "no email");
eq(matchOption("Auto", ["Select…", "Personal Auto", "Homeowners"]), "Personal Auto", "option contains");
eq(matchOption("Texas", ["TX", "FL"]), "TX", "state code option");

// ——— the prototype's call, end to end ———
const FORM: CrmFormField[] = [
  { selector: "#first", label: "First name", required: true, kind: "text", options: [] },
  { selector: "#last", label: "Last name", required: true, kind: "text", options: [] },
  { selector: "#phone", label: "Phone", required: true, kind: "tel", options: [] },
  { selector: "#lob", label: "Line of business", required: true, kind: "select", options: ["Auto", "Home", "Health"] },
  { selector: "#zip", label: "ZIP code", required: true, kind: "text", options: [] },
  { selector: "#dob", label: "Date of birth", required: true, kind: "date", options: [] },
  { selector: "#email", label: "Email", required: true, kind: "email", options: [] },
  { selector: "#street", label: "Street address", required: false, kind: "text", options: [] },
];
const CALL = [
  ["TX", "Hi, this is Sam from Oak Street Insurance. You asked for an auto quote on our website?"],
  ["RX", "Yes, hi! This is Jordan Reed."],
  ["TX", "Thanks for reaching out, Jordan. What would you like to insure?"],
  ["RX", "My car. I just moved to Austin, so I need new auto coverage."],
  ["TX", "Welcome to Austin! What's the ZIP code at the new place?"],
  ["RX", "It's seven eight seven zero four."],
  ["TX", "And your date of birth, for the quote?"],
  ["RX", "May fourteenth, nineteen ninety."],
  ["TX", "One last thing: what's the best email to send the quote to?"],
  ["RX", "Jordan dot Reed at example dot com."],
].map(([direction, text]) => ({ direction, text }));

let draft = draftFromForm(startingDraft("call-1", "+15125550199"), { fields: FORM, url: "https://crm.test/contacts/new" }, "(512) 555-0199");
eq(draft.fields.find((f) => f.slot === "phone")?.value, "(512) 555-0199", "dialed number goes in");
eq(draft.fields.find((f) => f.slot === "phone")?.source, "dialed", "phone source");
eq(missingRequired(draft).length, 6, "six required still missing");

// Lines arrive one at a time; values tick off as they are heard.
for (let n = 1; n <= CALL.length; n++) {
  draft = applyHeard(draft, extractHeard(CALL.slice(0, n), draft.fields), `00:${String(n).padStart(2, "0")}`);
  if (n === 2) eq(missingRequired(draft).map((f) => f.slot), ["line", "zip", "dob", "email"], "after the name");
  if (n === 8) eq(missingRequired(draft).map((f) => f.slot), ["email"], "only email left");
}
const v = (k: string) => draft.fields.find((f) => f.key === k)?.value;
eq([v("#first"), v("#last"), v("#lob"), v("#zip"), v("#dob"), v("#email")], ["Jordan", "Reed", "Auto", "78704", "May 14, 1990", "jordan.reed@example.com"], "all heard");
eq(v("#street"), null, "street never said: left blank, not guessed");
eq(draft.fields.find((f) => f.key === "#zip")?.heardAt, "00:06", "heard at the line's time");
assert(canSave(draft), "complete draft can be saved");
eq(draftName(draft), "Jordan Reed", "name");

// Broker fixes a mishearing; later lines never overwrite the broker's value.
draft = editDraftField(draft, "#zip", "78705");
draft = applyHeard(draft, extractHeard(CALL, draft.fields), "00:30");
eq(v("#zip"), "78705", "edited value kept");
eq(draft.fields.find((f) => f.key === "#zip")?.source, "edited", "edited source");

// Clearing a required field blocks Save again.
const cleared = editDraftField(draft, "#email", "");
assert(!canSave(cleared), "missing email blocks save");

// What gets typed into the CRM: the form's own formats.
const fill = valuesForCrm(draft);
eq(fill.find((f) => f.selector === "#dob")?.value, "1990-05-14", "date input gets ISO");
eq(fill.find((f) => f.selector === "#lob")?.value, "Auto", "select option");
assert(!fill.some((f) => f.selector === "#street"), "blank optional field not sent");
const textDob = valuesForCrm({ ...draft, fields: draft.fields.map((f) => (f.key === "#dob" ? { ...f, kind: "text" as const } : f)) });
eq(textDob.find((f) => f.selector === "#dob")?.value, "05/14/1990", "text DOB gets US format");

// A field the CRM asks for that Amor has no pattern for: only if the broker asked for it by name.
const other = draftFromForm(startingDraft("c", "+1"), { fields: [{ selector: "#occ", label: "Occupation", required: true, kind: "text", options: [] }], url: "" }, "");
eq(extractHeard([{ direction: "RX", text: "I'm a teacher." }], other.fields), {}, "not asked: nothing");
eq(extractHeard([{ direction: "TX", text: "And your occupation?" }, { direction: "RX", text: "I'm a teacher." }], other.fields), { "#occ": "teacher" }, "asked: the answer");

// Customer words about home that aren't about coverage don't pick a line.
eq(extractHeard([{ direction: "RX", text: "Sorry, I'm driving home." }], draft.fields)["#lob"], undefined, "no line from chit-chat");

// Eduardo's call: the broker said the name and read the email back.
{
  const heard = extractHeard(
    [
      { direction: "TX", text: "Andre Batchiste, is that you?" },
      { direction: "TX", text: "And mister Andrea Batiste," },
      { direction: "TX", text: "And the email is eduardo@global.com." },
      { direction: "TX", text: "Is your email still old@example.com?" },
    ],
    draft.fields,
  );
  eq([heard["#first"], heard["#last"], heard["#email"]], ["Andrea", "Batiste", "eduardo@global.com"], "broker read-back counts, questions don't");
}

console.log("newContact.test.ts OK");
