import {
  decideMatch,
  heardCustomerName,
  joinSpelledLetters,
  nameSearchVariants,
  looseNameQueries,
  splitFullName,
  type CrmCandidate,
} from "./callerMatch";
import { normalizeCrmUrl } from "./crmSettings";
import { comparePhones, extractPhones, formatUsPhone, phoneSearchVariants } from "./phone";

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

// ——— phone ———
assert(comparePhones("+13055550117", "305-555-0117") === "exact", "e164 vs dashed");
assert(comparePhones("(305) 555-0117", "3055550117") === "exact", "paren vs digits");
assert(comparePhones("555-0117", "+13055550117") === "local", "7-digit stored number");
assert(comparePhones("+13055550118", "305-555-0117") === "none", "different number");
assert(comparePhones("0117", "305-555-0117") === "none", "too short");
assert(phoneSearchVariants("+13055550117")[0] === "305-555-0117", "dashed first");
assert(phoneSearchVariants("+13055550117").includes("555-0117"), "last-7 variant");
assert(phoneSearchVariants("+13055550117").includes("3055550117"), "digits variant");
assert(formatUsPhone("+13055550117") === "(305) 555-0117", "format");
assert(
  extractPhones("Andre Baptiste Customer · 305-555-0117 · Homestead").length === 1,
  "extract one phone",
);
assert(extractPhones("Premium $3,795 12/12/2026").length === 0, "money and dates are not phones");

// ——— matching ———
const rows: CrmCandidate[] = [
  { ref: "1", title: "Andre Baptiste", text: "Andre Baptiste Customer · 305-555-0117", phones: ["305-555-0117"] },
  { ref: "2", title: "Carmen Delgado", text: "Carmen Delgado Customer · 305-555-0104", phones: ["305-555-0104"] },
];
let d = decideMatch(rows, { phone: "+13055550117" });
assert(d.kind === "found" && d.best.ref === "1" && d.basis === "phone", "phone finds one");

d = decideMatch(rows, { phone: "+13055550199" });
assert(d.kind === "none", "unknown phone → none");

d = decideMatch(rows, { firstName: "Andre", lastName: "Baptiste" });
assert(d.kind === "found" && d.best.ref === "1" && d.basis === "name", "full name finds one");

d = decideMatch(rows, { firstName: "andré", lastName: "BAPTIST" });
assert(d.kind === "found" && d.best.ref === "1", "accents, case and one-letter slip");

d = decideMatch(rows, { lastName: "Baptiste" });
assert(d.kind === "found" && d.best.ref === "1", "surname alone, only one person");

// Household phone: two people share a number → tie until the name is heard.
const household: CrmCandidate[] = [
  { ref: "a", title: "Maria Lopez", text: "Maria Lopez (512) 555-0142", phones: ["(512) 555-0142"] },
  { ref: "b", title: "Carlos Lopez", text: "Carlos Lopez (512) 555-0142", phones: ["(512) 555-0142"] },
];
d = decideMatch(household, { phone: "+15125550142" });
assert(d.kind === "ambiguous" && d.tied.length === 2, "shared phone → ambiguous");
d = decideMatch(household, { phone: "+15125550142", firstName: "Maria" });
assert(d.kind === "found" && d.best.ref === "a", "heard first name breaks the tie");

d = decideMatch(household, { lastName: "Lopez" });
assert(d.kind === "ambiguous", "surname shared by two → ambiguous");

// A task row that mentions a first name is not a match.
d = decideMatch(
  [{ ref: "t", title: "Call Andre about renewal", text: "Call Andre about renewal", phones: [] }],
  { phone: "+13055550117", firstName: "Andre" },
);
assert(d.kind === "none", "weak first-name-only hit is ignored");

// ——— names heard on the call ———
let n = heardCustomerName([
  { direction: "TX", text: "Hi, this is Sam from Oak Street Insurance. Am I speaking with Maria?" },
  { direction: "RX", text: "Yes, this is Maria." },
]);
assert(n?.firstName === "Maria" && !n.lastName, "first name from both sides");

n = heardCustomerName([
  { direction: "RX", text: "Hi, my name is Andre Baptiste and I'm calling about my renewal." },
]);
assert(n?.firstName === "Andre" && n.lastName === "Baptiste", "full name from customer");

n = heardCustomerName([{ direction: "TX", text: "Thanks for holding, Mr. Brennan." }]);
assert(n?.lastName === "Brennan", "title + surname from broker");

n = heardCustomerName([{ direction: "RX", text: "I'm calling about my bill." }]);
assert(n === null, "no name");

// ——— helpers ———
assert(splitFullName("Baptiste, Andre").firstName === "Andre", "last, first");
assert(splitFullName("Andre Baptiste").lastName === "Baptiste", "first last");
assert(
  nameSearchVariants({ firstName: "Andre", lastName: "Baptiste" })[0] === "Andre Baptiste",
  "full name searched first",
);

// ——— CRM address ———
assert(normalizeCrmUrl("crm.example.com") === "https://crm.example.com/", "adds https");
assert(normalizeCrmUrl("https://baydesk-quote-compass.lovable.app/") === "https://baydesk-quote-compass.lovable.app/", "keeps url");
assert(normalizeCrmUrl("javascript:alert(1)") === null, "rejects non-web");
assert(normalizeCrmUrl("not a url") === null, "rejects junk");

{
  const t = (direction: string, text: string) => [{ direction, text }];
  const mr = heardCustomerName(t("TX", "Is this Mr. Baptiste?"));
  assert(mr?.lastName === "Baptiste" && !mr.firstName, `title means surname: ${JSON.stringify(mr)}`);
  assert(heardCustomerName(t("RX", "Hi, this is Linda Kowalczyk calling"))?.lastName === "Kowalczyk", "customer says full name");
}
{
  // Eduardo's call, 2026-12-17: speech-to-text spellings and a "Mister" title.
  const lines = ["Mister Batchips.", "Andre Batchiste, is that you?", "And mister Andrea Batiste,"];
  for (const dir of ["TX", "RX"]) {
    const n = heardCustomerName(lines.map((text) => ({ direction: dir, text })));
    assert(n?.firstName === "Andrea" && n.lastName === "Batiste", `${dir} latest full name wins: ${JSON.stringify(n)}`);
  }
  const t = (direction: string, text: string) => [{ direction, text }];
  assert(heardCustomerName(t("TX", "Mister Batchips."))?.lastName === "Batchips", "Mister + surname");
  const you = heardCustomerName(t("TX", "Andre Batchiste, is that you?"));
  assert(you?.firstName === "Andre" && you.lastName === "Batchiste", `"is that you": ${JSON.stringify(you)}`);
  assert(heardCustomerName(t("TX", "Thanks, right?")) === null, "not a name");
  // Spelling slack: whole name only.
  const row = (title: string) => ({ ref: "r", title, text: title, phones: ["305-555-0199"], href: null });
  const crm = [row("Andre Baptiste"), row("Andrew Jones")];
  assert(decideMatch(crm, { firstName: "Andrea", lastName: "Batiste" }).kind === "found", "Andrea Batiste ~ Andre Baptiste");
  assert(decideMatch(crm, { firstName: "Andrea", lastName: "Smith" }).kind !== "found", "different surname is not a match");
  assert(looseNameQueries({ firstName: "Andrea", lastName: "Batiste" }).join() === "Bat,And", "prefix queries");
  // Email in a row identifies the person.
  const withEmail = [{ ref: "r", title: "Carmen Delgado", text: "Carmen Delgado carmen@example.com", phones: [], href: null }];
  const e = decideMatch(withEmail, { email: "Carmen@Example.com" });
  assert(e.kind === "found" && e.basis === "email", `email match: ${e.kind}`);
}
{
  // BayDesk lists Michael Okafor twice on one screen: the search dropdown and the table row.
  const dropdown = { ref: "a", title: "Michael Okafor", text: "Michael Okafor Customer · 305-555-0109", phones: ["305-555-0109"], href: null };
  const row = { ref: "b", title: "Michael Okafor", text: "Michael Okafor Customer Active 305-555-0109 michael.okafor@example.com Cutler Bay", phones: ["305-555-0109"], href: null };
  const other = { ref: "c", title: "Michelle Okafor", text: "Michelle Okafor 305-555-0190", phones: ["305-555-0190"], href: null };
  const d1 = decideMatch([dropdown, row], { firstName: "Michael", lastName: "Okafor" });
  assert(d1.kind === "found" && d1.best.title === "Michael Okafor", `one person listed twice: ${d1.kind}`);
  const d2 = decideMatch([dropdown, row], { firstName: "Mike", lastName: "Okafor" });
  assert(d2.kind === "found", `nickname Mike → Michael: ${d2.kind}`);
  const d3 = decideMatch([dropdown, row, other], { lastName: "Okafor" });
  assert(d3.kind === "ambiguous" && d3.tied.length === 2, `two different Okafors stay a choice: ${d3.kind}`);
  const twin = { ...row, phones: ["305-555-0199"], text: "Michael Okafor 305-555-0199" };
  assert(decideMatch([dropdown, twin], { firstName: "Michael", lastName: "Okafor" }).kind === "ambiguous", "same name, different phones: two people");
}
{
  // Eduardo's call, 2026-12-17 09:06: the customer's words landed on the broker's side.
  const call = ["Hello. Hello.", "It's Michael Okafor.", "How are you, Michael?", "Ok. Sounds good. So..."];
  const n = heardCustomerName(call.map((text) => ({ direction: "TX", text })));
  assert(n?.firstName === "Michael" && n.lastName === "Okafor", `name on the broker side: ${JSON.stringify(n)}`);
  const t = (direction: string, text: string) => heardCustomerName([{ direction, text }]);
  assert(t("TX", "Hi, this is Sam Jones from Oak Street Insurance.") === null, "broker introducing themself is not the caller");
  assert(t("TX", "This is Sam.") === null, "broker's first name alone is not the caller");
  assert(t("TX", "Michael Okafor.")?.lastName === "Okafor", "a turn that is only a name");
  assert(t("TX", "Sounds Good.") === null, "short sentence is not a name");
  assert(t("RX", "It's Michael Okafor.")?.firstName === "Michael", "customer intro");
}
console.log("callerMatch.test.ts OK");

{
  // Eduardo's call, 2026-12-17: Stephanie Guerra was never heard; Jorge Medina was.
  const call = [
    "Ok. Can you confirm your last name for me? Is it Stephanie",
    "first name and Gajah, last name?",
    "Yeah. G u e r r a.",
    "Ok. Stephanie Guerra.",
    "Ok. Sounds good, Stephanie.",
    "So",
  ];
  const n = heardCustomerName(call.map((text) => ({ direction: "TX", text })));
  assert(n?.firstName === "Stephanie" && n.lastName === "Guerra", `Stephanie Guerra: ${JSON.stringify(n)}`);
  const t = (text: string) => heardCustomerName([{ direction: "TX", text }]);
  const ok = t("Ok. Stephanie Guerra.");
  assert(ok?.firstName === "Stephanie" && ok.lastName === "Guerra", `name after "Ok.": ${JSON.stringify(ok)}`);
  const spelled = heardCustomerName([
    { direction: "TX", text: "Is it Stephanie? And your last name?" },
    { direction: "TX", text: "Yeah. G u e r r a." },
  ]);
  assert(spelled?.firstName === "Stephanie" && spelled.lastName === "Guerra", `spelled surname: ${JSON.stringify(spelled)}`);
  const are = t("Ok. Are you Jorge Medina?");
  assert(are?.firstName === "Jorge" && are.lastName === "Medina", `"are you": ${JSON.stringify(are)}`);
  assert(joinSpelledLetters("G-U-E-R-R-A") === "Guerra", "dashes");
  assert(joinSpelledLetters("It's G. U. E. R. R. A.") === "It's Guerra", "dots");
  assert(t("Ok. Sounds good.") === null, "short reply is not a name");
  assert(t("Is it okay?") === null, "is it + ordinary word");
}
{
  // 2026-12-17: the broker never used a sentence the phrase list knew.
  // "at" sits between "is it" and the name, and a period sits before "Right".
  const call = [
    "I'm talking with Thiago?",
    "Hey, Tiago. It's Eduardo from Amor Insurance.",
    "I'm checking about your renewal. So",
    "is it at Thiago Barros. Right? Ok.",
    "So I want you to double-check if we can",
  ];
  const n = heardCustomerName(call.map((text) => ({ direction: "TX", text })));
  assert(n?.firstName === "Thiago" && n.lastName === "Barros", `Thiago Barros from an unknown sentence: ${JSON.stringify(n)}`);
  const t = (text: string) => heardCustomerName([{ direction: "TX", text }]);
  const one = t("is it at Thiago Barros. Right? Ok.");
  assert(one?.firstName === "Thiago" && one.lastName === "Barros", `filler and a period still count: ${JSON.stringify(one)}`);
  assert(t("Hey, Tiago.")?.firstName === "Tiago" && !t("Hey, Tiago.")?.lastName, "hey is a greeting, still only a first name");
  assert(t("It's Eduardo from Amor Insurance.") === null, "broker intro stays out");
  assert(t("Amor Insurance") === null, "company is not a person");
  assert(t("Oak Street") === null, "a street is not a person");
  assert(t("Hi, this is Sam from Oak Street Insurance.") === null, "broker from a company is not the caller");
  assert(t("Thanks, right?") === null, "thanks, right is not a name");
  assert(t("Sounds Good.") === null, "short sentence is still not a name");
  assert(t("Is it okay?") === null, "is it + ordinary word stays empty");
  // The sentence shape is fixed. The person is whoever is on this call.
  for (const [first, last] of [
    ["Maria", "Lopez"],
    ["Priya", "Nandakumar"],
    ["Carlos", "Mendes"],
    ["D'Angelo", "Rossi"],
  ]) {
    const heard = heardCustomerName(
      [
        `I'm talking with ${first}?`,
        `Hey, ${first}. It's Eduardo from Amor Insurance.`,
        `is it at ${first} ${last}. Right? Ok.`,
      ].map((text) => ({ direction: "TX", text })),
    );
    assert(heard?.firstName === first && heard.lastName === last, `${first} ${last} is the caller: ${JSON.stringify(heard)}`);
    assert(nameSearchVariants(heard ?? {})[0] === `${first} ${last}`, `CRM search text is ${first} ${last}`);
  }
}
