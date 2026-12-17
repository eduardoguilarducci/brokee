/**
 * Phone helpers for finding a caller in a web CRM.
 *
 * CRMs store and search phone numbers in many shapes ("305-555-0117",
 * "(305) 555-0117", "3055550117", "+1 305 555 0117"), and their search boxes are
 * often format-sensitive. Amor compares numbers on their digits and tries a few
 * common spellings when it types into a CRM's search.
 */

/** Digits only. */
export function phoneDigits(raw: string | null | undefined): string {
  return String(raw ?? "").replace(/\D/g, "");
}

/**
 * National significant number for NANP (US/Canada) numbers: the last 10 digits
 * of a +1 number. Other numbers return all their digits (without the country
 * code only when it is +1).
 */
export function nationalDigits(raw: string | null | undefined): string {
  let d = phoneDigits(raw);
  if (d.length === 11 && d.startsWith("1")) d = d.slice(1);
  return d;
}

export type PhoneMatch = "exact" | "local" | "none";

/**
 * Compare two phone numbers whatever their formatting.
 * - exact: same last 10 digits (same number, with or without +1)
 * - local: same last 7 digits only (the CRM stored it without an area code)
 */
export function comparePhones(a: string | null | undefined, b: string | null | undefined): PhoneMatch {
  const x = nationalDigits(a);
  const y = nationalDigits(b);
  if (x.length < 7 || y.length < 7) return "none";
  if (x.length >= 10 && y.length >= 10) {
    return x.slice(-10) === y.slice(-10) ? "exact" : "none";
  }
  return x.slice(-7) === y.slice(-7) ? "local" : "none";
}

/**
 * Phone-looking substrings in free text (result rows, record pages).
 * Phone shapes only: 555-0117, 10 digits (US), 11 with a leading 1, or +country.
 * Keep in step with phonesIn() in pageAgent.ts, which runs inside the CRM page.
 */
export function extractPhones(text: string): string[] {
  const out: string[] = [];
  const re = /(?:\+?\d[\d\s().-]{5,}\d)/g;
  for (const m of text.matchAll(re)) {
    const raw = m[0].trim();
    const d = phoneDigits(raw);
    const ok =
      (d.length === 7 && /^\d{3}[-.\s]\d{4}$/.test(raw)) ||
      d.length === 10 ||
      (d.length === 11 && d.startsWith("1")) ||
      (raw.startsWith("+") && d.length >= 8 && d.length <= 15);
    if (ok && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(raw)) out.push(raw);
  }
  return out;
}

export type PhoneQueryKind = "dashed" | "last7" | "digits" | "paren" | "e164" | "dotted" | "raw";

/**
 * Spellings to type into a CRM search box, most likely first.
 * Dashed US format first because most US agency systems display it that way;
 * the last-7 form catches CRMs that match on substrings of a formatted number.
 */
export function phoneQueries(raw: string): Array<{ kind: PhoneQueryKind; text: string }> {
  const d = nationalDigits(raw);
  if (d.length === 10) {
    const a = d.slice(0, 3);
    const b = d.slice(3, 6);
    const c = d.slice(6);
    return [
      { kind: "dashed", text: `${a}-${b}-${c}` },
      { kind: "last7", text: `${b}-${c}` },
      { kind: "digits", text: d },
      { kind: "paren", text: `(${a}) ${b}-${c}` },
      { kind: "e164", text: `+1${d}` },
      { kind: "dotted", text: `${a}.${b}.${c}` },
    ];
  }
  if (d.length === 7) {
    return [
      { kind: "last7", text: `${d.slice(0, 3)}-${d.slice(3)}` },
      { kind: "digits", text: d },
    ];
  }
  const all = phoneDigits(raw);
  return all
    ? [
        { kind: "digits", text: all },
        { kind: "e164", text: `+${all}` },
      ]
    : [];
}

export function phoneSearchVariants(raw: string): string[] {
  return unique(phoneQueries(raw).map((q) => q.text));
}

/** Display a number the way US brokers read it. */
export function formatUsPhone(raw: string | null | undefined): string {
  const d = nationalDigits(raw);
  if (d.length === 10) return `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  return String(raw ?? "");
}

function unique(list: string[]): string[] {
  return [...new Set(list.filter(Boolean))];
}
