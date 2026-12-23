/**
 * Amor's memory of customers and calls: the shapes written to the local data
 * folder (see electron/amorStore.ts and docs/product/DATA_FOLDER.md).
 *
 * The CRM stays the official record. Amor keeps what happened on calls (the
 * evidence) and what it learned about each customer, every fact with where it
 * came from, so the model can use it as context on the next call.
 */
import type { CallChange, CallMention, FollowUp } from "../crm/callChanges";
import type { CrmRecordSummary } from "../crm/lookupRunner";

export type Speaker = "broker" | "customer";

export type TranscriptEntry = {
  /** Seconds from the start of the call, when known. */
  at: number | null;
  speaker: Speaker;
  text: string;
};

/** Everything Amor knows about a call when it ends. Written once, at hang-up. */
export type CallCapture = {
  callId: string;
  startedAt: string | null;
  endedAt: string;
  durationSec: number | null;
  direction: "inbound" | "outbound";
  /** The other side's number (E.164 when known). */
  phone: string;
  /** Who the call was with, as far as Amor knows. */
  customer: { name: string | null; crmRecordUrl: string | null };
  crmHost: string | null;
  /** The CRM record as Amor read it during the call (null: not found or no CRM). */
  crmRecord: CrmRecordSummary | null;
  transcript: TranscriptEntry[];
  /** Changes Amor heard (proposed, not yet saved anywhere). */
  heardChanges: CallChange[];
  mentions: CallMention[];
};

export type PartStatus = "done" | "skipped" | "not_found" | "failed";
export type PartResult = { status: PartStatus; message?: string | null };

/** What the broker decided at hang-up, and what the CRM accepted. */
export type CallOutcome = {
  callId: string;
  kind: "update_record" | "new_client" | "memory_only";
  savedAt: string;
  customer: { name: string | null; crmRecordUrl: string | null };
  /** Every proposed change, with the broker's tick and edits. */
  changes: CallChange[];
  note: string | null;
  followUp: FollowUp | null;
  mentions: CallMention[];
  crm: { fields: PartResult; note: PartResult; task: PartResult } | null;
  /** New client created from the call: the values written. */
  createdFields?: Array<{ label: string; value: string }>;
};

export type FactSource = "crm" | "call" | "broker";

export type Fact = {
  value: string;
  source: FactSource;
  /** When Amor saw it (ISO). */
  seenAt: string;
  callId: string | null;
  /** The customer's words, when it came from a call. */
  quote?: string | null;
};

export type CustomerProfile = {
  schema: "amor.customer/1";
  id: string;
  name: string | null;
  phones: string[];
  crm: { recordUrl: string | null; host: string | null; fields: Array<{ label: string; value: string }>; readAt: string | null };
  /** Best current value per fact (address, email, dob, …), each with its source. */
  facts: Record<string, Fact>;
  vehicles: Array<{ text: string; status: "current" | "removed" | "mentioned"; callId: string; at: string; quote: string }>;
  drivers: Array<{ text: string; callId: string; at: string; quote: string }>;
  lifeEvents: Array<{ text: string; callId: string; at: string; quote: string }>;
  followUps: Array<{ title: string; due: string | null; status: "open" | "done"; callId: string; createdAt: string; inCrm: boolean }>;
  calls: Array<{ callId: string; at: string; durationSec: number | null; direction: "inbound" | "outbound"; summary: string | null }>;
  createdAt: string;
  updatedAt: string;
};

export type QuoteRecord = {
  schema: "amor.quote/1";
  id: string;
  customerId: string;
  callId: string;
  at: string;
  carrier: string | null;
  premium: string | null;
  period: string | null;
  line: string | null;
  saidBy: "customer" | "broker" | null;
  status: "discussed" | "sent" | "won" | "lost";
  quote: string;
};

export type TimelineEvent = {
  at: string;
  type: "call" | "crm_update" | "note" | "follow_up" | "quote" | "mention" | "new_client";
  callId: string;
  text: string;
  data?: Record<string, unknown>;
};

/** What the call screen shows (and a model can read) about a customer before the call. */
export type CustomerContext = {
  customerId: string;
  name: string | null;
  memory: string;
  lastCall: { at: string; summary: string | null } | null;
  openFollowUps: Array<{ title: string; due: string | null }>;
  folder: string;
};
