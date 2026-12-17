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
  /** Heard on the call; an exact email in a CRM row identifies the person. */
  email?: string | null;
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
  emailMatch?: boolean;
};

export type MatchDecision =
  | { kind: "found"; best: ScoredCandidate; basis: "phone+name" | "phone" | "name" | "email"; ranked: ScoredCandidate[] }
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

/**
 * Speech-to-text misspells names ("Batiste", "Batchiste" for "Baptiste"): allow one
 * edit from 5 letters and two from 8, as long as the first letter agrees.
 */
export function tokenEq(a: string, b: string): boolean {
  if (a === b) return true;
  const na = NICKNAMES[a] ?? a;
  const nb = NICKNAMES[b] ?? b;
  if (na === nb) return true;
  const shorter = Math.min(a.length, b.length);
  if (shorter < 5 || a[0] !== b[0]) return false;
  return editDistance(a, b, shorter >= 8 ? 2 : 1) <= (shorter >= 8 ? 2 : 1);
}

/** Common US short forms, so "Mike Okafor" finds "Michael Okafor". */
const NICKNAMES: Record<string, string> = Object.fromEntries(
  (
    [
      ["michael", "mike mikey mick"], ["william", "will bill billy liam"], ["robert", "rob bob bobby robbie"],
      ["richard", "rick dick rich"], ["james", "jim jimmy jamie"], ["john", "jack johnny"], ["joseph", "joe joey"],
      ["thomas", "tom tommy"], ["christopher", "chris"], ["daniel", "dan danny"], ["matthew", "matt"],
      ["anthony", "tony"], ["steven", "steve"], ["stephen", "steve"], ["edward", "ed eddie ted"],
      ["kenneth", "ken kenny"], ["andrew", "andy drew"], ["benjamin", "ben benny"], ["samuel", "sam sammy"],
      ["alexander", "alex"], ["nicholas", "nick"], ["jonathan", "jon"], ["gregory", "greg"], ["raymond", "ray"],
      ["patricia", "pat patty trish"], ["elizabeth", "liz beth betty lizzie"], ["jennifer", "jen jenny"],
      ["katherine", "kate katie kathy"], ["catherine", "cathy kate"], ["margaret", "maggie peggy meg"],
      ["victoria", "vicky tori"], ["stephanie", "steph"], ["deborah", "deb debbie"], ["rebecca", "becky"],
      ["susan", "sue susie"], ["teresa", "terry tess"], ["francisco", "paco frank"], ["francis", "frank"],
      ["frederick", "fred"], ["eduardo", "edu"], ["guillermo", "memo"], ["jose", "pepe"], ["alejandro", "alex"],
    ] as Array<[string, string]>
  ).flatMap(([full, shorts]) => shorts.split(" ").map((s) => [s, full] as [string, string])),
);

/** Levenshtein distance, stopping early once it exceeds max. */
function editDistance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      cur.push(v);
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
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
  const email = who.email?.trim().toLowerCase();
  const emailMatch = !!email && email.includes("@") && `${c.title} ${c.text}`.toLowerCase().includes(email);
  const score =
    (emailMatch ? PHONE_EXACT : 0) +
    (phoneMatch === "exact" ? PHONE_EXACT : phoneMatch === "local" ? PHONE_LOCAL : 0) +
    (nm === "full" ? NAME_FULL : nm === "last" ? NAME_LAST : nm === "first" ? NAME_FIRST : 0);
  return { ...c, score, phoneMatch, nameMatch: nm, emailMatch };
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

/**
 * Two results are the same person when the names agree and nothing contradicts it:
 * a CRM often lists someone twice on one screen (a search dropdown over a table).
 */
export function samePerson(a: CrmCandidate, b: CrmCandidate): boolean {
  const ta = tokens(a.title);
  const tb = tokens(b.title);
  if (ta.length < 2 || tb.length < 2) return false;
  const [short, long] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  if (!short.every((t) => long.some((u) => tokenEq(u, t)))) return false;
  const da = a.phones.map((p) => p.replace(/\D/g, "").slice(-10));
  const db = b.phones.map((p) => p.replace(/\D/g, "").slice(-10));
  if (da.length > 0 && db.length > 0 && !da.some((d) => db.includes(d))) return false;
  return true;
}

/** Keep one result per person: the best scored, and among equals one with a link. */
function onePerPerson(ranked: ScoredCandidate[]): ScoredCandidate[] {
  const out: ScoredCandidate[] = [];
  for (const c of ranked) {
    const i = out.findIndex((o) => samePerson(o, c));
    if (i < 0) out.push(c);
    else if (c.score === out[i].score && !out[i].href && c.href) out[i] = c;
  }
  return out;
}

export function decideMatch(candidates: CrmCandidate[], who: CallerIdentity): MatchDecision {
  const ranked = onePerPerson(
    dedupe(candidates)
      .map((c) => scoreCandidate(c, who))
      .filter((c) => c.score >= MIN_SCORE)
      .sort((a, b) => b.score - a.score),
  );
  if (ranked.length === 0) return { kind: "none", ranked };

  const best = ranked[0];
  const tied = ranked.filter((c) => best.score - c.score < TIE_MARGIN);
  if (tied.length > 1) return { kind: "ambiguous", tied, ranked };

  const phoneOk = best.phoneMatch !== "none";
  const nameFull = best.nameMatch === "full";
  if (phoneOk && nameFull) return { kind: "found", best, basis: "phone+name", ranked };
  if (phoneOk) return { kind: "found", best, basis: "phone", ranked };
  if (best.emailMatch) return { kind: "found", best, basis: "email", ranked };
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
/** Words that start ordinary short sentences ("Sounds good.", "It's fine."), never a bare name. */
const NOT_BARE = new Set([
  "it's", "its", "this", "that", "that's", "there", "sounds", "looks", "see", "got", "have", "nice", "talk",
  "bye", "goodbye", "you", "we", "they", "he", "she", "i", "i'm", "me", "my", "your", "our", "what", "who",
  "how", "why", "when", "where", "one", "two", "all", "any", "please", "excuse", "let", "let's", "can",
  "will", "would", "could", "should", "do", "did", "does", "is", "are", "was", "were", "be", "been",
  "street", "avenue", "road", "insurance", "policy", "auto", "home", "health", "life", "quote", "claim",
]);
const NOT_NAMES = new Set([
  "calling", "here", "speaking", "fine", "good", "great", "okay", "ok", "sorry", "just",
  "looking", "trying", "interested", "the", "a", "with", "from", "not", "so", "very",
  "doing", "well", "glad", "happy", "going", "having", "really", "still", "also",
  "thanks", "thank", "yes", "yeah", "yep", "no", "sure", "perfect", "alright", "cool", "hi", "hello", "and", "but",
]);

const TITLE = /^(mr|mrs|ms|miss|mister|missus|misses|dr|doctor)$/i;
const TITLE_WORDS = "(?:[Mm]r|[Mm]rs|[Mm]s|[Mm]iss|[Mm]ister|[Mm]issus|[Mm]isses|[Dd]r|[Dd]octor)\\.?";

function cleanName(raw: string): { firstName?: string; lastName?: string } | null {
  const words = raw
    .split(/\s+/)
    .map((w) => w.replace(/[^A-Za-z'\-]/g, ""))
    .filter(Boolean)
    .slice(0, 3);
  // "Mr. Baptiste", "Mrs Lopez": the title means the next word is a surname.
  if (words.length >= 2 && TITLE.test(words[0])) {
    // "Mister Andrea Batiste": first and last; "Mr. Baptiste": surname only.
    return words.length >= 3 ? { firstName: words[1], lastName: words[2] } : { lastName: words[1] };
  }
  if (words.length === 0) return null;
  if (words.length === 1 && TITLE.test(words[0])) return null;
  if (NOT_NAMES.has(words[0].toLowerCase())) return null;
  if (words.length === 1) return { firstName: words[0] };
  return { firstName: words[0], lastName: words[words.length - 1] };
}

/** Same rules as the call reader, for a quote the model pointed at. */
export function parseHeardName(raw: string): { firstName?: string; lastName?: string } | null {
  return cleanName(raw);
}

const CAP_NAME = /^[A-Z][a-zA-Z'\-]+$/;
/** Words that can sit between "is it" and whoever is on the call ("is it at Maria Lopez"). */
const NAME_FILLERS = new Set(["at", "a", "the", "uh", "um", "like", "just"]);
/** A company or a place, never the person on the call. */
const ORG_WORDS = new Set(["insurance", "agency", "street", "company", "group"]);

function nameKey(word: string): string {
  return word.toLowerCase().replace(/[^a-z']/g, "");
}

/** A word that can be part of the caller's name. "Insurance", "Thanks", "Right" cannot. */
export function isCallerNameWord(word: string): boolean {
  const w = nameKey(word);
  if (w.length < 2) return false;
  if (NOT_NAMES.has(w) || NOT_BARE.has(w) || ORG_WORDS.has(w)) return false;
  if (w === "right" || w === "correct" || w === "hey" || w === "morning" || w === "afternoon" || w === "evening") return false;
  return true;
}

/**
 * Join a spelled-out word back together: "G u e r r a", "G-U-E-R-R-A", "G. U. E. R. R. A."
 * become "Guerra". Needs at least three letters so "I a…" style noise is left alone.
 */
export function joinSpelledLetters(text: string): string {
  return text.replace(/(?<![\w'])[A-Za-z](?:(?:\.?\s+|\.|-)[A-Za-z]){2,}\b\.?/g, (run) => {
    const letters = run.replace(/[^A-Za-z]/g, "");
    return letters[0].toUpperCase() + letters.slice(1).toLowerCase();
  });
}

/** Does this turn contain a spelled-out word? Returns it joined, or null. */
function spelledWord(text: string): string | null {
  const m = text.match(/(?<![\w'])[A-Za-z](?:(?:\.?\s+|\.|-)[A-Za-z]){2,}\b/);
  if (!m) return null;
  const letters = m[0].replace(/[^A-Za-z]/g, "");
  return letters[0].toUpperCase() + letters.slice(1).toLowerCase();
}

type NameSpan = {
  raw: string;
  start: number;
  end: number;
  name: { firstName?: string; lastName?: string };
};

function wordTokens(text: string): Array<{ word: string; start: number; end: number }> {
  const out: Array<{ word: string; start: number; end: number }> = [];
  for (const m of text.matchAll(/[A-Za-z][A-Za-z'\-]*/g)) {
    const start = m.index ?? 0;
    out.push({ word: m[0], start, end: start + m[0].length });
  }
  return out;
}

/** Longest run of 1–3 capitalized name-words. "Oak Street" stops at Street. */
function personSpans(text: string): NameSpan[] {
  const toks = wordTokens(text);
  const spans: NameSpan[] = [];
  let i = 0;
  while (i < toks.length) {
    const first = toks[i];
    if (!CAP_NAME.test(first.word) || !isCallerNameWord(first.word)) {
      i++;
      continue;
    }
    let raw = first.word;
    let end = first.end;
    let last = i;
    for (let n = 1; n < 3 && i + n < toks.length; n++) {
      const next = toks[i + n];
      if (!/^\s+$/.test(text.slice(end, next.start))) break;
      if (!CAP_NAME.test(next.word) || !isCallerNameWord(next.word)) break;
      raw += ` ${next.word}`;
      end = next.end;
      last = i + n;
    }
    const name = cleanName(raw);
    if (name) spans.push({ raw, start: first.start, end, name });
    i = last + 1;
  }
  return spans;
}

/** "It's Eduardo from Amor Insurance": the broker, not the caller. */
function isSelfIntro(text: string, span: NameSpan, broker: boolean): boolean {
  if (!broker || !span.name.firstName || !span.name.lastName) return false;
  const before = text.slice(0, span.start);
  const after = text.slice(span.end);
  return (
    /\b(?:it's|it is|this is|i am|i'm|my name is)\s*$/i.test(before) &&
    /^\s*,?\s*(?:from|with|at|calling|here)\b/i.test(after)
  );
}

const ADDRESS_CUE =
  /\b(?:speaking (?:with|to)|talking (?:with|to)|is this|is it|is that|are you|hi|hello|hey|good (?:morning|afternoon|evening))\b/gi;

/** The name after an identity cue, with a few filler words allowed in between. */
function addressedSpan(text: string, spans: NameSpan[], broker: boolean): NameSpan | null {
  let found: NameSpan | null = null;
  for (const cue of text.matchAll(ADDRESS_CUE)) {
    const cueEnd = (cue.index ?? 0) + cue[0].length;
    let fillers = 0;
    for (const t of wordTokens(text)) {
      if (t.start < cueEnd) continue;
      if (NAME_FILLERS.has(nameKey(t.word))) {
        fillers++;
        if (fillers > 3) break;
        continue;
      }
      const span = spans.find((s) => s.start === t.start);
      if (span && !isSelfIntro(text, span, broker)) found = span;
      break;
    }
  }
  return found;
}

/** "<Name>. Right?" — the confirmation can sit later, punctuation in between. Any caller, not one fixed name. */
function confirmedSpan(text: string, spans: NameSpan[], broker: boolean): NameSpan | null {
  let found: NameSpan | null = null;
  for (const span of spans) {
    if (isSelfIntro(text, span, broker)) continue;
    if (!/\b(?:is that you|is it you|right|correct)\b/i.test(text.slice(span.end))) continue;
    if (!found || span.end - span.start > found.end - found.start) found = span;
  }
  return found;
}

/** A First+Last later in the call that continues a first name already heard. */
function completedSpan(spans: NameSpan[], heardFirst: string | undefined, text: string, broker: boolean): NameSpan | null {
  if (!heardFirst) return null;
  const want = normalizeName(heardFirst);
  for (const span of spans) {
    if (!span.name.firstName || !span.name.lastName) continue;
    if (isSelfIntro(text, span, broker)) continue;
    if (tokenEq(normalizeName(span.name.firstName), want)) return span;
  }
  return null;
}

/**
 * Pull the customer's name from the conversation. Known phrases still count
 * ("my name is Andre Baptiste", "is this Mr. Brennan?"). A capitalized name
 * also counts when the turn addresses it, confirms it, or completes a first
 * name already heard — the sentence around it does not have to be one we listed.
 * Returns the most complete name heard; a later name of the same length wins.
 */
export function heardCustomerName(turns: TranscriptTurn[]): { firstName?: string; lastName?: string } | null {
  let best: { firstName?: string; lastName?: string } | null = null;
  const consider = (n: { firstName?: string; lastName?: string } | null) => {
    if (!n) return;
    const size = (n.firstName ? 1 : 0) + (n.lastName ? 1 : 0);
    const bestSize = best ? (best.firstName ? 1 : 0) + (best.lastName ? 1 : 0) : 0;
    if (size >= bestSize) best = { ...best, ...n };
  };
  let askedFor: "first" | "last" | null = null;
  for (const turn of turns) {
    const raw = turn.text || "";
    const broker = turn.direction === "TX";
    // A spelled name ("G u e r r a") answers the last name or first name just asked about;
    // with no question, it completes the half of the name still missing.
    const spelled = spelledWord(raw);
    if (spelled && !NOT_NAMES.has(spelled.toLowerCase())) {
      const current = best as { firstName?: string; lastName?: string } | null;
      if (askedFor === "first") consider({ firstName: spelled });
      else if (askedFor === "last" || (current?.firstName && !current.lastName)) consider({ lastName: spelled });
    }
    if (/\b(?:last name|surname|family name)\b/i.test(raw)) askedFor = "last";
    else if (/\bfirst name\b/i.test(raw)) askedFor = "first";
    else if (!spelled) askedFor = null;
    const text = joinSpelledLetters(raw);
    // "It's Michael Okafor", "My name is…": usually the customer, but the same words can
    // land on the broker's side of the transcript (shared mic, a broker repeating it).
    // There only a full name counts, and never "This is Sam from Oak Street Insurance".
    for (const m of text.matchAll(
      new RegExp(`\\b(?:[Mm]y name is|[Mm]y name's|[Tt]his is|I am|I'm|[Ii]t's|[Nn]ame is)\\s+(${NAME_WORD}(?:\\s+${NAME_WORD}){0,2})([^.!?]*)`, "g"),
    )) {
      const n = cleanName(m[1]);
      if (broker && (!n?.firstName || !n.lastName || /^\s*,?\s*(?:from|with|at|calling|here)\b/i.test(m[2]))) continue;
      consider(n);
    }
    for (const m of text.matchAll(new RegExp(`\\b[Ll]ast name is\\s+(${NAME_WORD})`, "g"))) {
      consider({ lastName: m[1] });
    }
    // A sentence that is only a name: "Michael Okafor.", "Ok. Stephanie Guerra."
    for (const sentence of text.split(/(?<=[.!?])\s+/)) {
      const bare = sentence.trim().match(new RegExp(`^(${NAME_WORD}\\s+${NAME_WORD}(?:\\s+${NAME_WORD})?)[.!]?$`));
      if (bare && !bare[1].split(/\s+/).some((w) => NOT_BARE.has(w.toLowerCase()) || NOT_NAMES.has(w.toLowerCase()))) {
        consider(cleanName(bare[1]));
      }
    }
    if (broker) {
      for (const m of text.matchAll(
        new RegExp(`\\b(?:speaking (?:with|to)|[Ii]s this|[Ii]s it|[Ii]s that|[Aa]re you|talking (?:with|to)|[Hh]i|[Hh]ello|[Gg]ood (?:morning|afternoon|evening))\\s*,?\\s+(${NAME_WORD}(?:\\s+${NAME_WORD})?)`, "g"),
      )) {
        consider(cleanName(m[1]));
      }
      // "Andre Baptiste, is that you?" / "Andre Baptiste, right?"
      for (const m of text.matchAll(
        new RegExp(`(?:^|[.!?]\\s+|\\b[Aa]nd\\s+)(${NAME_WORD}(?:\\s+${NAME_WORD})?)\\s*,?\\s+(?:is that you|is it you|right|correct)\\b`, "g"),
      )) {
        consider(cleanName(m[1]));
      }
    }
    // Either side: "Mr. Baptiste", "Mister Andrea Batiste".
    for (const m of text.matchAll(new RegExp(`\\b${TITLE_WORDS}\\s+(${NAME_WORD}(?:\\s+${NAME_WORD})?)`, "g"))) {
      const words = m[1].split(/\s+/);
      consider(words.length === 2 ? { firstName: words[0], lastName: words[1] } : { lastName: words[0] });
    }
    // Whatever the sentence: a name span the turn addresses, confirms, or uses
    // to finish a first name already heard. Company words and the broker's own
    // "this is … from …" introduction never count.
    const spans = personSpans(text);
    consider(addressedSpan(text, spans, broker)?.name ?? null);
    consider(confirmedSpan(text, spans, broker)?.name ?? null);
    // After this turn's own cues, so "Hey, Maria … Maria Lopez" still completes.
    const known = best as { firstName?: string; lastName?: string } | null;
    consider(completedSpan(spans, known?.firstName, text, broker)?.name ?? null);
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

/**
 * The transcript may misspell a name ("Andrea Batiste"): short prefixes find the
 * record, and only a whole-name match (with a little spelling slack) counts.
 */
export function looseNameQueries(who: CallerIdentity): string[] {
  const f = who.firstName?.trim();
  const l = who.lastName?.trim();
  if (!f || !l) return [];
  const out: string[] = [];
  if (l.length >= 4) out.push(l.slice(0, 3));
  if (f.length >= 4) out.push(f.slice(0, 3));
  return [...new Set(out)];
}
