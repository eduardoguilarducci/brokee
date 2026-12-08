/**
 * On-call Navigator intake.
 * The demo seeds one URL, but filling is always LLM/browser-tool driven from call context —
 * not hardcoded field selectors or formResponse endpoints.
 */

import { withBrowserAutomationPremise } from "../agent/browserAutomationPremise";

/** Demo intake surface used when a call starts (replaceable later via config). */
export const DEMO_INTAKE_URL =
  "https://docs.google.com/forms/d/e/1FAIpQLSeEkYcBPME9gu2n-FsCEbc3Tb2y8EVtxfFDuH11bSEGBF-pug/viewform";

/** @deprecated use DEMO_INTAKE_URL */
export const BROKER_FORM_VIEW_URL = DEMO_INTAKE_URL;

export type IntakeContext = {
  targetUrl: string;
  fullName: string;
  phoneNumber: string;
  dateOfBirth?: string;
  email?: string;
  policyType?: string;
  carrier?: string;
  notes?: string;
  extraFields?: Record<string, string>;
};

/** Call-context payload used to seed the Navigator intake brief. */
export type BrokerFormPayload = {
  fullName: string;
  dateOfBirth: string;
  phoneNumber: string;
  option?: string;
};

export function defaultBrokerDob(fullName?: string): string {
  const seed = (fullName || "customer").split("").reduce((n, c) => n + c.charCodeAt(0), 0);
  const year = 1975 + (seed % 25);
  const month = String((seed % 12) + 1).padStart(2, "0");
  const day = String((seed % 27) + 1).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function normalizeQuoteToken(token: string): string {
  const trimmed = token.trim();
  if (!trimmed) return trimmed;
  return trimmed.startsWith("#") ? trimmed : `#${trimmed}`;
}

/**
 * Pull a confirmation / quote / order token from Navigator reply or page text.
 * Site-agnostic — does not assume a fixed Google Forms message.
 */
export function extractBrokerQuoteNumber(text: string): string | null {
  if (!text?.trim()) return null;

  const named = text.match(/Your quote number is\s*([#A-Z0-9][A-Z0-9-]{3,})/i);
  if (named?.[1]) return normalizeQuoteToken(named[1]);

  const newQuote = text.match(
    /\bnew\s+quote\s+received\s*[:\-–]?\s*(#?[A-Z0-9]+(?:-[A-Z0-9]+)+|#?[A-Z0-9]{5,})/i,
  );
  if (newQuote?.[1]) return normalizeQuoteToken(newQuote[1]);

  const labeled = text.match(
    /\b(?:quote\s*(?:number|order|id)|confirmation(?:\s*(?:number|code|id))?|order\s*(?:number|id)|reference|n[uú]mero\s+da\s+cota[cç][aã]o)\s*[:#\-–]?\s*(#?[A-Z0-9]+(?:-[A-Z0-9]+)+|#?[A-Z0-9]{5,})/i,
  );
  if (labeled?.[1]) return normalizeQuoteToken(labeled[1]);

  const firstLine = text.trim().split(/\r?\n/, 1)[0]?.trim() ?? "";
  if (/^#?[A-Z0-9]+(?:-[A-Z0-9]+)+$/i.test(firstLine)) {
    return normalizeQuoteToken(firstLine);
  }
  if (firstLine.toUpperCase() === "NONE") return null;

  const hashed = text.match(/\b(#[A-Z0-9]+(?:-[A-Z0-9]+)+)\b/i);
  if (hashed?.[1]) {
    const token = hashed[1];
    if (!/^#(?:[0-9A-F]{3}|[0-9A-F]{6}|[0-9A-F]{8})$/i.test(token)) return token;
  }

  return null;
}

/**
 * LLM Navigator brief for on-call intake.
 * Always includes the shared browser-automation premise, then call-specific context.
 */
export function buildIntakeNavPrompt(ctx: IntakeContext): string {
  const lines: string[] = [
    "TASK — On-call intake (apply the premise above):",
    `Target (already warming / open, or open now): ${ctx.targetUrl}`,
    "",
    "Fill ONLY from this call context:",
    `- Full name: ${ctx.fullName}`,
    `- Phone number: ${ctx.phoneNumber}`,
  ];
  if (ctx.dateOfBirth) lines.push(`- Date of birth: ${ctx.dateOfBirth}`);
  if (ctx.email) lines.push(`- Email: ${ctx.email}`);
  if (ctx.policyType) lines.push(`- Policy type: ${ctx.policyType}`);
  if (ctx.carrier) lines.push(`- Carrier: ${ctx.carrier}`);
  if (ctx.notes) lines.push(`- Notes: ${ctx.notes}`);
  if (ctx.extraFields) {
    for (const [key, value] of Object.entries(ctx.extraFields)) {
      if (value) lines.push(`- ${key}: ${value}`);
    }
  }

  lines.push(
    "",
    "Complete the form/workflow now. Return the confirmation quote/order id on line 1.",
  );

  return withBrowserAutomationPremise(lines.join("\n"));
}

/** @deprecated use buildIntakeNavPrompt */
export function buildBrokerFormNavPrompt(payload: {
  fullName: string;
  dateOfBirth: string;
  phoneNumber: string;
  option?: string;
}): string {
  return buildIntakeNavPrompt({
    targetUrl: DEMO_INTAKE_URL,
    fullName: payload.fullName,
    phoneNumber: payload.phoneNumber,
    dateOfBirth: payload.dateOfBirth,
    extraFields: payload.option ? { Option: payload.option } : undefined,
  });
}
