/**
 * Capture-time redaction for lesson events.
 * Password fields, payment numbers, and government-id shapes lose plaintext
 * before the event line is appended. Insurance task PII stays until the lesson
 * marks it as a parameter.
 */

import type { RecEvent, RedactedValue, RedactionKind } from "./schema";

const CARD_DIGITS = /(?:\d[ -]*?){13,19}/;
const SSN = /\b\d{3}-?\d{2}-?\d{4}\b/;

const SECRET_AUTOCOMPLETE = new Set([
  "password",
  "current-password",
  "new-password",
  "cc-number",
  "cc-csc",
  "cc-exp",
  "cc-exp-month",
  "cc-exp-year",
]);

const SECRET_ROLES = new Set(["password"]);

export function classifySecretText(text: string): RedactionKind | null {
  const compact = text.replace(/[\s-]/g, "");
  if (CARD_DIGITS.test(text) && compact.length >= 13 && compact.length <= 19 && /^\d+$/.test(compact)) {
    return "payment";
  }
  if (SSN.test(text)) {
    return "government-id";
  }
  return null;
}

export function classifySecretField(input: {
  role?: string | null;
  autocomplete?: string | null;
  type?: string | null;
  name?: string | null;
}): RedactionKind | null {
  const role = (input.role || "").trim().toLowerCase();
  const autocomplete = (input.autocomplete || "").trim().toLowerCase();
  const type = (input.type || "").trim().toLowerCase();
  const name = (input.name || "").trim().toLowerCase();

  if (type === "password" || SECRET_ROLES.has(role)) {
    return "password";
  }
  if (SECRET_AUTOCOMPLETE.has(autocomplete)) {
    return autocomplete.startsWith("cc-") ? "payment" : "password";
  }
  if (name.includes("password") || name.includes("passwd") || name.includes("secret")) {
    return "password";
  }
  if (name.includes("ssn") || name.includes("social-security") || name.includes("social_security")) {
    return "government-id";
  }
  if (
    name.includes("card") ||
    name.includes("credit") ||
    name.includes("cvv") ||
    name.includes("cvc")
  ) {
    return "payment";
  }
  return null;
}

export function redactedValue(kind: RedactionKind): RedactedValue {
  return { redacted: true, kind };
}

/**
 * Returns a copy of the event with secret plaintext removed from the payload.
 * Frames are not modified — Learn is the moment frames leave the machine.
 */
export function redactEventForCapture(event: RecEvent): RecEvent {
  const payload = { ...event.payload };
  let changed = false;

  const fieldKind = classifySecretField({
    role: typeof payload.role === "string" ? payload.role : null,
    autocomplete: typeof payload.autocomplete === "string" ? payload.autocomplete : null,
    type: typeof payload.inputType === "string" ? payload.inputType : null,
    name:
      typeof payload.fieldName === "string"
        ? payload.fieldName
        : typeof payload.name === "string"
          ? payload.name
          : null,
  });

  if (event.type === "text.input" || event.type === "key.press") {
    const text =
      typeof payload.text === "string"
        ? payload.text
        : typeof payload.value === "string"
          ? payload.value
          : null;
    const textKind = text ? classifySecretText(text) : null;
    const kind = fieldKind || textKind;
    if (kind) {
      delete payload.text;
      delete payload.value;
      payload.redacted = redactedValue(kind);
      changed = true;
    }
  }

  if (event.type === "narration.segment" && payload.secret === true) {
    payload.text = "";
    payload.redacted = redactedValue("password");
    delete payload.secret;
    changed = true;
  }

  if (typeof payload.clipboard === "string") {
    const clipKind = classifySecretText(payload.clipboard) || fieldKind;
    if (clipKind) {
      delete payload.clipboard;
      payload.redacted = redactedValue(clipKind);
      changed = true;
    }
  }

  if (!changed) {
    return event;
  }
  return { ...event, payload };
}
