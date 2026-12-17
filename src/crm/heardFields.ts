/**
 * Values for a new client, heard on the call (I-21). Only what the CUSTOMER said
 * counts, read with the broker's last question as context ("What's the ZIP?" →
 * "seven eight seven zero four"). No model: patterns for the fields every US
 * personal-lines CRM asks for, plus "the broker asked for <label>" for the rest.
 * A field nobody talked about stays empty; nothing is guessed.
 */
import { heardCustomerName, splitFullName, type TranscriptTurn } from "./callerMatch";
import { matchOption, US_STATES, type DraftField } from "./newContact";

const DIGIT: Record<string, string> = {
  zero: "0", oh: "0", o: "0", one: "1", two: "2", three: "3", four: "4", five: "5", six: "6", seven: "7", eight: "8", nine: "9",
};
const TEENS: Record<string, number> = {
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };
const ORD: Record<string, number> = {
  first: 1, second: 2, third: 3, fourth: 4, fifth: 5, sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10, eleventh: 11,
  twelfth: 12, thirteenth: 13, fourteenth: 14, fifteenth: 15, sixteenth: 16, seventeenth: 17, eighteenth: 18, nineteenth: 19,
  twentieth: 20, thirtieth: 30,
};
const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
const MONTH_NAMES = MONTHS.map((m) => m[0].toUpperCase() + m.slice(1));

const tokens = (s: string) =>
  s
    .toLowerCase()
    .replace(/[,.;!?]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);

/** Runs of spoken or written digits: "seven eight seven zero four" → ["78704"]. */
export function digitRuns(text: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (const t of tokens(text)) {
    if (/^\d+$/.test(t)) cur += t;
    else if (DIGIT[t] !== undefined && (t !== "o" || cur)) cur += DIGIT[t];
    else {
      if (cur) out.push(cur);
      cur = "";
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** 1..99 from tokens at i: "fourteen", "twenty one", "eighty-one". Returns [value, tokensUsed]. */
function smallNumber(t: string[], i: number): [number, number] | null {
  const a = t[i];
  if (a === undefined) return null;
  if (/^\d{1,2}$/.test(a)) return [+a, 1];
  if (TEENS[a] !== undefined) return [TEENS[a], 1];
  if (TENS[a] !== undefined) {
    const b = t[i + 1];
    if (b && DIGIT[b] !== undefined && b !== "oh" && b !== "o" && b !== "zero") return [TENS[a] + +DIGIT[b], 2];
    return [TENS[a], 1];
  }
  if (DIGIT[a] !== undefined && a !== "oh" && a !== "o") return [+DIGIT[a], 1];
  return null;
}

/** Day of month: "14", "14th", "fourteenth", "twenty first", "fourteen". */
function dayAt(t: string[], i: number): [number, number] | null {
  const a = t[i];
  if (!a) return null;
  const m = a.match(/^(\d{1,2})(st|nd|rd|th)?$/);
  if (m) return [+m[1], 1];
  if (ORD[a] !== undefined) return [ORD[a], 1];
  if (TENS[a] !== undefined && t[i + 1] && ORD[t[i + 1]] !== undefined && ORD[t[i + 1]] < 10) return [TENS[a] + ORD[t[i + 1]], 2];
  const n = smallNumber(t, i);
  return n && n[0] >= 1 && n[0] <= 31 ? n : null;
}

/** "1990", "nineteen ninety", "nineteen eighty one", "two thousand five", "nineteen oh five". */
function yearAt(t: string[], i: number): [number, number] | null {
  const a = t[i];
  if (!a) return null;
  if (/^(19|20)\d{2}$/.test(a)) return [+a, 1];
  if (a === "two" && t[i + 1] === "thousand") {
    let j = i + 2;
    if (t[j] === "and") j++;
    const n = smallNumber(t, j);
    return n ? [2000 + n[0], j - i + n[1]] : [2000, 2];
  }
  const hi = TEENS[a] ?? (a === "twenty" ? 20 : undefined);
  if (hi === undefined || hi < 19) return null;
  if ((t[i + 1] === "oh" || t[i + 1] === "o") && t[i + 2] && DIGIT[t[i + 2]] !== undefined) return [hi * 100 + +DIGIT[t[i + 2]], 3];
  const lo = smallNumber(t, i + 1);
  if (!lo || lo[0] < 10) return null;
  return [hi * 100 + lo[0], 1 + lo[1]];
}

/** A date said on a call → "May 14, 1990". */
export function spokenDate(text: string): string | null {
  const num = text.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  if (num && +num[1] <= 12 && +num[2] <= 31) return `${MONTH_NAMES[+num[1] - 1]} ${+num[2]}, ${num[3]}`;
  const t = tokens(text);
  for (let i = 0; i < t.length; i++) {
    const mi = MONTHS.findIndex((m) => t[i] === m || (t[i].length >= 3 && t[i] === m.slice(0, 3)));
    if (mi < 0) continue;
    let j = i + 1;
    if (t[j] === "the") j++;
    const d = dayAt(t, j);
    if (!d || d[0] < 1 || d[0] > 31) continue;
    j += d[1];
    if (t[j] === "of") j++;
    const y = yearAt(t, j);
    if (!y) continue;
    return `${MONTH_NAMES[mi]} ${d[0]}, ${y[0]}`;
  }
  return null;
}

/** "jordan dot reed at example dot com" or "jordan.reed@example.com" → the address. */
export function spokenEmail(text: string): string | null {
  const literal = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  if (literal) return literal[0].toLowerCase();
  const t = text
    .toLowerCase()
    .replace(/[,!?]/g, " ")
    .replace(/\.\s*$/, "")
    .replace(/\s+(dot|period)\s+/g, ".")
    .replace(/\s+(underscore)\s+/g, "_")
    .replace(/\s+(dash|hyphen)\s+/g, "-")
    .replace(/\s+at\s+/g, "@");
  const m = t.match(/([a-z0-9._-]+)@([a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:com|net|org|edu|gov|us|io|co|me|info|biz))\b/);
  return m ? `${m[1]}@${m[2]}` : null;
}

const LINES: Array<[RegExp, string]> = [
  [/\b(auto|car|cars|vehicle|truck|suv|minivan|motorcycle)\b/i, "Auto"],
  [/\b(home|house|homeowners?|condo|renters?|apartment)\b/i, "Home"],
  [/\b(health|medical|marketplace|obamacare)\b/i, "Health"],
  [/\b(life insurance|term life|whole life)\b/i, "Life"],
  [/\b(business|commercial|liability)\b/i, "Commercial"],
];

const FILLER = /^(?:(?:yes|yeah|yep|sure|ok|okay|um|uh|so|well)[,.]?\s+)*(?:i'm an?|i am an?|it's|it is|that's|that is|i'm|i am|my \w+ is)?\s*/i;

const askedAbout = (question: string, re: RegExp) => re.test(question);

/**
 * Values heard for the draft's fields, keyed by field key. Only fields with a
 * value are present. Values stay as said (display form); valuesForCrm formats
 * them for the CRM.
 */
export function extractHeard(turns: TranscriptTurn[], fields: DraftField[]): Record<string, string> {
  const out: Record<string, string> = {};
  const set = (pred: (f: DraftField) => boolean, value: string | null | undefined) => {
    if (!value) return;
    for (const f of fields) {
      if (!pred(f) || out[f.key]) continue;
      if (f.kind === "select") {
        const opt = matchOption(value, f.options);
        if (opt) out[f.key] = opt;
      } else out[f.key] = value;
    }
  };

  // Name: the same rules the caller lookup uses ("This is Jordan Reed", or a name
  // the turn addresses or confirms even in a sentence we have not listed).
  const name = heardCustomerName(turns);
  if (name) {
    set((f) => f.slot === "first_name", name.firstName);
    set((f) => f.slot === "last_name", name.lastName);
    if (name.firstName && name.lastName) set((f) => f.slot === "full_name", `${name.firstName} ${name.lastName}`);
  }

  let question = "";
  for (const turn of turns) {
    const text = (turn.text || "").trim();
    if (!text) continue;
    if (turn.direction === "TX") {
      // A broker's read-back counts ("And the email is jordan@gmail.com."), not a question.
      if (!/\?\s*$/.test(text) && (/\be-?mail (?:is|address is)\b/i.test(text) || /@/.test(text))) {
        set((f) => f.slot === "email", spokenEmail(text));
      }
      question = text;
      continue;
    }
    const q = question.toLowerCase();

    if (askedAbout(q, /e-?mail/) || /\bat\b.*\bdot\b|@/i.test(text)) set((f) => f.slot === "email", spokenEmail(text));

    if (askedAbout(q, /birth|born|\bdob\b|how old|birthday/) || /\b(born|birthday|date of birth)\b/i.test(text)) {
      set((f) => f.slot === "dob", spokenDate(text));
    }

    if (askedAbout(q, /\bzip\b|postal/) || /\bzip\b/i.test(text)) {
      const zip = digitRuns(text).find((d) => d.length === 5);
      set((f) => f.slot === "zip", zip);
    }

    const street = text.match(
      /\b(\d{1,6}\s+(?:[A-Z][a-z]+\s+){1,3}(?:Street|St|Avenue|Ave|Road|Rd|Drive|Dr|Lane|Ln|Boulevard|Blvd|Court|Ct|Way|Place|Pl|Terrace|Circle|Parkway|Pkwy|Trail|Loop))\b\.?/,
    );
    if (street && (askedAbout(q, /address|street|where do you live/) || /\b(live at|living at|address is|it's at|moved to|moving to|new address|new place is)\b/i.test(text))) {
      set((f) => f.slot === "street", street[1]);
      // "4410 Palm Avenue, Miami" / "… in Miami": the city right after the street.
      const after = text.slice((street.index ?? 0) + street[0].length).match(/^\.?,?\s+(?:in\s+)?([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/);
      const town = after?.[1];
      if (town && !US_STATES.some(([n]) => n === town) && !/^(Apt|Apartment|Unit|Suite|Ste|And|But|So|Then)\b/.test(town)) {
        set((f) => f.slot === "city", town);
      }
    }

    const moved = text.match(/\b(?:live|living|moved|moving|based|located)\s+(?:in|to)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
    const city = moved?.[1] ?? (askedAbout(q, /\bcity\b|\btown\b/) ? text.replace(FILLER, "").match(/^([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/)?.[1] : null);
    if (city && !US_STATES.some(([n]) => n === city)) set((f) => f.slot === "city", city);

    for (const [stateName, code] of US_STATES) {
      if (new RegExp(`\\b${stateName}\\b`).test(text) || (askedAbout(q, /\bstate\b/) && new RegExp(`\\b${code}\\b`).test(text))) {
        set((f) => f.slot === "state", stateName);
        break;
      }
    }

    const aboutCoverage = askedAbout(q, /insur|cover|quote|policy|looking for|help you|calling about/) || /insur|coverage|quote|policy/i.test(text);
    for (const [re, line] of LINES) {
      if (aboutCoverage && re.test(text)) {
        set((f) => f.slot === "line", line);
        break;
      }
    }

    // Any other field: its choices said out loud, or the broker asked for it by name.
    for (const f of fields) {
      if (out[f.key] || f.slot !== "other") continue;
      if (f.kind === "select") {
        const said = f.options.find((o) => o.length >= 3 && new RegExp(`\\b${o.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(text));
        if (said) out[f.key] = said;
        continue;
      }
      const words = f.label.toLowerCase().replace(/[*:]/g, "").split(/\s+/).filter((w) => w.length >= 4);
      if (words.length === 0 || !words.some((w) => q.includes(w))) continue;
      const answer = text.replace(FILLER, "").replace(/[.!]+$/, "").trim();
      if (answer && answer.split(/\s+/).length <= 6) out[f.key] = answer;
    }
  }
  return out;
}

/**
 * Fill name slots the phrase rules missed with the name a lookup already accepted
 * (rules or a model quote). A value already heard stays. An email is not a name.
 */
export function mergeHeardName(
  fields: DraftField[],
  heard: Record<string, string>,
  fullName: string | null | undefined,
): Record<string, string> {
  if (!fullName || fullName.includes("@")) return heard;
  const name = splitFullName(fullName);
  if (!name.firstName && !name.lastName) return heard;
  const out = { ...heard };
  const set = (slot: DraftField["slot"], value: string | undefined) => {
    if (!value) return;
    for (const f of fields) {
      if (f.slot !== slot || out[f.key]) continue;
      out[f.key] = value;
    }
  };
  set("first_name", name.firstName);
  set("last_name", name.lastName);
  if (name.firstName && name.lastName) set("full_name", `${name.firstName} ${name.lastName}`);
  return out;
}
