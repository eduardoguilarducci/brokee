/**
 * Decide which CRM record is the person on the call.
 *
 * Pure logic, no DOM: the page agent collects candidate rows from whatever CRM
 * is open, and this module scores them against what Amor knows about the caller
 * (the phone number from the call, and the first/last name heard on the call or
 * typed by the broker). Works the same for any CRM.
 */
import { comparePhones } from "./phone";

export type CallerIdentity = {
  phone?: string | null;
  firstName?: string | null;
  lastName?: string | null;
};

/** One clickable result found on a CRM page. */
export type CrmCandidate = {
  /** Handle the page agent uses to open this result. */
  ref: string;
  /** Best guess at the person's name (link text, first cell, bold text). */
  title: string;
  /** All visible text of the result. */
  text: string;
  phones: string[];
  href?: string | null;
};

export type ScoredCandidate = CrmCandidate & {
  score: number;
  phoneMatch: "exact" | "local" | "none";
  nameMatch: "full" | "last" | "first" | "none";
};

export type MatchDecision =
  | { kind: "found"; best: ScoredCandidate; basis: "phone+name" | "phone" | "name"; ranked: ScoredCandidate[] }
  | { kind: "ambiguous"; tied: ScoredCandidate[]; ranked: ScoredCandidate[] }
  | { kind: "none"; ranked: ScoredCandidate[] };

const PHONE_EXACT = 100;
const PHONE_LOCAL = 60;
const NAME_FULL = 80;
const NAME_LAST = 40;
const NAME_FIRST = 15;
/** Below this, a result is noise (e.g. a task that mentions a first name). */
const MIN_SCORE = 40;
/** Results this close to the best are a tie the broker or the heard name must break. */
const TIE_MARGIN = 10;

export function normalizeName(raw: string | null | undefined): string {
  return String(raw ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z' -]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(raw: string | null | undefined): string[] {
  return normalizeName(raw)
    .split(/[ -]/)
    .map((t) => t.replace(/'/g, ""))
    .filter((t) => t.length > 1);
}

/** Speech-to-text often drops or swaps one letter in a surname. */
function tokenEq(a: string, b: string): boolean {
  if (a === b) return true;
  if (Math.min(a.length, b.length) < 5) return false;
  return editDistanceAtMostOne(a, b);
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function hasToken(hay: string[], needle: string | null | undefined): boolean {
  const want = tokens(needle);
  if (want.length === 0) return false;
  return want.every((w) => hay.some((h) => tokenEq(h, w)));
}

export function nameMatch(
  candidateName: string,
  who: CallerIdentity,
): ScoredCandidate["nameMatch"] {
  const hay = tokens(candidateName);
  if (hay.length === 0) return "none";
  const first = hasToken(hay, who.firstName);
  const last = hasToken(hay, who.lastName);
  if (first && last) return "full";
  if (last) return "last";
  if (first) return "first";
  return "none";
}

export function scoreCandidate(c: CrmCandidate, who: CallerIdentity): ScoredCandidate {
  let phoneMatch: ScoredCandidate["phoneMatch"] = "none";
  if (who.phone) {
    for (const p of c.phones) {
      const m = comparePhones(p, who.phone);
      if (m === "exact") {
        phoneMatch = "exact";
        break;
      }
      if (m === "local") phoneMatch = "local";
    }
  }
  // Prefer the title for names; fall back to the row text when the title is empty.
  let nm = nameMatch(c.title, who);
  if (nm === "none" && c.title.trim().length === 0) nm = nameMatch(c.text, who);
  const score =
    (phoneMatch === "exact" ? PHONE_EXACT : phoneMatch === "local" ? PHONE_LOCAL : 0) +
    (nm === "full" ? NAME_FULL : nm === "last" ? NAME_LAST : nm === "first" ? NAME_FIRST : 0);
  return { ...c, score, phoneMatch, nameMatch: nm };
}

function dedupe(list: CrmCandidate[]): CrmCandidate[] {
  const seen = new Set<string>();
  const out: CrmCandidate[] = [];
  for (const c of list) {
    const key = c.href ? `h:${c.href}` : `t:${normalizeName(c.title)}|${c.phones.join(",")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(c);
  }
  return out;
}

export function decideMatch(candidates: CrmCandidate[], who: CallerIdentity): MatchDecision {
  const ranked = dedupe(candidates)
    .map((c) => scoreCandidate(c, who))
    .filter((c) => c.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score);
  if (ranked.length === 0) return { kind: "none", ranked };

  const best = ranked[0];
  const tied = ranked.filter((c) => best.score - c.score < TIE_MARGIN);
  if (tied.length > 1) return { kind: "ambiguous", tied, ranked };

  const phoneOk = best.phoneMatch !== "none";
  const nameFull = best.nameMatch === "full";
  if (phoneOk && nameFull) return { kind: "found", best, basis: "phone+name", ranked };
  if (phoneOk) return { kind: "found", best, basis: "phone", ranked };
  // Name only: a full first+last match is enough; a surname alone is only enough
  // when no first name is known and it is the only person with that surname.
  if (nameFull) return { kind: "found", best, basis: "name", ranked };
  if (best.nameMatch === "last" && !who.firstName && ranked.length === 1) {
    return { kind: "found", best, basis: "name", ranked };
  }
  return { kind: "ambiguous", tied: ranked.slice(0, 5), ranked };
}

/** Narrow a tie with a name heard later in the call. */
export function resolveWithName(tied: CrmCandidate[], who: CallerIdentity): MatchDecision {
  return decideMatch(tied, who);
}

// ——— Names heard on the call ———

export type TranscriptTurn = {
  /** "TX" is the broker (this Mac), anything else is the customer. */
  direction: string;
  text: string;
};

const NAME_WORD = "[A-Z][a-zA-Z'\\-]+";
const NOT_NAMES = new Set([
  "calling", "here", "speaking", "fine", "good", "great", "okay", "ok", "sorry", "just",
  "looking", "trying", "interested", "the", "a", "with", "from", "not", "so", "very",
  "doing", "well", "glad", "happy", "going", "having", "really", "still", "also",
]);

function cleanName(raw: string): { firstName?: string; lastName?: string } | null {
  const words = raw
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z'\-]/g, ""))
    .filter(Boolean)
    .slice(0, 3);
  // "Mr. Baptiste", "Mrs Lopez": the title means the next word is a surname.
  if (words.length >= 2 && /^(mr|mrs|ms|miss|dr)$/i.test(words[0])) return { lastName: words[1] };
  if (words.length === 0) return null;
  if (words.length === 1 && /^(mr|mrs|ms|miss|dr)$/i.test(words[0])) return null;
  if (NOT_NAMES.has(words[0].toLowerCase())) return null;
  if (words.length === 1) return { firstName: words[0] };
  return { firstName: words[0], lastName: words[words.length - 1] };
}

/**
 * Pull the customer's name from the conversation: "my name is Andre Baptiste",
 * "this is Maria" (customer), "am I speaking with Maria Lopez?", "is this
 * Mr. Brennan?" (broker). Returns the most complete name heard, latest wins on ties.
 */
export function heardCustomerName(turns: TranscriptTurn[]): { firstName?: string; lastName?: string } | null {
  let best: { firstName?: string; lastName?: string } | null = null;
  const consider = (n: { firstName?: string; lastName?: string } | null) => {
    if (!n) return;
    const size = (n.firstName ? 1 : 0) + (n.lastName ? 1 : 0);
    const bestSize = best ? (best.firstName ? 1 : 0) + (best.lastName ? 1 : 0) : 0;
    if (size >= bestSize) best = { ...best, ...n };
  };
  for (const turn of turns) {
    const text = turn.text || "";
    const broker = turn.direction === "TX";
    if (!broker) {
      for (const m of text.matchAll(
        new RegExp(`\\b(?:[Mm]y name is|[Mm]y name's|[Tt]his is|I am|I'm|[Ii]t's|[Nn]ame is)\\s+(${NAME_WORD}(?:\\s+${NAME_WORD}){0,2})`, "g"),
      )) {
        consider(cleanName(m[1]));
      }
      for (const m of text.matchAll(new RegExp(`\\b[Ll]ast name is\\s+(${NAME_WORD})`, "g"))) {
        consider({ lastName: m[1] });
      }
    } else {
      for (const m of text.matchAll(
        new RegExp(`\\b(?:speaking (?:with|to)|[Ii]s this|talking (?:with|to)|[Hh]i|[Hh]ello|[Gg]ood (?:morning|afternoon|evening))\\s*,?\\s+(${NAME_WORD}(?:\\s+${NAME_WORD})?)`, "g"),
      )) {
        consider(cleanName(m[1]));
      }
      for (const m of text.matchAll(new RegExp(`\\b(?:Mr|Mrs|Ms|Miss|Dr)\\.?\\s+(${NAME_WORD})`, "g"))) {
        consider({ lastName: m[1] });
      }
    }
  }
  return best;
}

/** Split "Andre Baptiste" or "Baptiste, Andre" into first/last. */
export function splitFullName(full: string | null | undefined): { firstName?: string; lastName?: string } {
  const raw = String(full ?? "").trim();
  if (!raw) return {};
  if (raw.includes(",")) {
    const [last, first] = raw.split(",").map((s) => s.trim());
    return { firstName: first || undefined, lastName: last || undefined };
  }
  const parts = raw.split(/\s+/);
  if (parts.length === 1) return { lastName: parts[0] };
  return { firstName: parts[0], lastName: parts[parts.length - 1] };
}

/** Search texts to try for a name, most specific first. */
export function nameSearchVariants(who: CallerIdentity): string[] {
  const out: string[] = [];
  const f = who.firstName?.trim();
  const l = who.lastName?.trim();
  if (f && l) out.push(`${f} ${l}`);
  if (l) out.push(l);
  if (f && l) out.push(`${l}, ${f}`);
  if (f && !l) out.push(f);
  return [...new Set(out)];
}
