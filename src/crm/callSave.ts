/**
 * The hang-up panel for an existing customer: what changed, a short call note
 * and a follow-up task, saved to the CRM with one press. Held in Amor until the
 * broker presses Save. Pure functions, shared by the session hook, the panel and
 * tests.
 */
import type { TranscriptTurn } from "./callerMatch";
import type { CrmRecordSummary } from "./lookupRunner";
import {
  draftCallNote,
  heardChanges,
  heardFollowUp,
  heardMentions,
  type CallChange,
  type CallMention,
  type FollowUp,
} from "./callChanges";
import type { RecordChange, UpdateRecordResult } from "./recordUpdater";
import type { PartResult } from "../memory/types";

export type CallSaveStatus = "ready" | "saving" | "saved" | "kept" | "failed";

export type CallSaveDraft = {
  callId: string;
  status: CallSaveStatus;
  customerName: string;
  recordUrl: string;
  changes: CallChange[];
  mentions: CallMention[];
  note: string;
  /** The broker edited the note: stop regenerating it when ticks change. */
  noteEdited: boolean;
  task: FollowUp | null;
  taskOn: boolean;
  /** Plain-words result of the save, per part. */
  results: Array<{ part: "fields" | "task" | "note" | "memory"; status: PartResult["status"]; text: string }>;
  /** Parts already in the CRM: a retry after a partial failure doesn't write them twice. */
  done: { fields: boolean; task: boolean; note: boolean };
  message: string | null;
};

const durationOf = (sec: number | null) => (sec == null ? null : `${Math.floor(sec / 60)}:${String(Math.round(sec % 60)).padStart(2, "0")}`);

export function buildCallSave(input: {
  callId: string;
  record: CrmRecordSummary;
  turns: TranscriptTurn[];
  endedAt: Date;
  durationSec: number | null;
}): CallSaveDraft {
  const changes = heardChanges(input.record, input.turns);
  const mentions = heardMentions(input.turns);
  const task = heardFollowUp(input.turns, mentions, input.endedAt);
  const draft: CallSaveDraft = {
    callId: input.callId,
    status: "ready",
    customerName: input.record.name,
    recordUrl: input.record.url,
    changes,
    mentions,
    note: "",
    noteEdited: false,
    task,
    taskOn: Boolean(task),
    results: [],
    done: { fields: false, task: false, note: false },
    message: null,
  };
  return { ...draft, note: noteFor(draft, input.endedAt, input.durationSec) };
}

/** Duration and date are read back from the first note line, so ticks can rebuild it. */
const META = /^Call(?: with .+?)? on (.+?)(?: \((\d+:\d{2})\))?\.$/;

function noteFor(d: CallSaveDraft, when?: Date, durationSec?: number | null): string {
  const first = d.note.split("\n")[0] ?? "";
  const m = first.match(META);
  const date = when ?? (m ? new Date(m[1]) : new Date());
  const duration = durationSec !== undefined ? durationOf(durationSec) : (m?.[2] ?? null);
  return draftCallNote({
    customerName: d.customerName,
    when: Number.isNaN(date.getTime()) ? new Date() : date,
    durationLabel: duration,
    changes: d.changes,
    mentions: d.mentions,
    followUp: d.taskOn ? d.task : null,
  });
}

const editable = (d: CallSaveDraft) => d.status === "ready" || d.status === "failed";
const withNote = (d: CallSaveDraft): CallSaveDraft => (d.noteEdited ? d : { ...d, note: noteFor(d) });

export function toggleChange(d: CallSaveDraft, key: string): CallSaveDraft {
  if (!editable(d)) return d;
  return withNote({ ...d, changes: d.changes.map((c) => (c.key === key ? { ...c, include: !c.include } : c)) });
}

export function editChange(d: CallSaveDraft, key: string, value: string): CallSaveDraft {
  if (!editable(d)) return d;
  const v = value.trim();
  return withNote({
    ...d,
    changes: d.changes.map((c) => (c.key === key ? { ...c, value: v || c.value, include: v ? true : c.include, source: v ? "edited" : c.source } : c)),
  });
}

export function setNote(d: CallSaveDraft, note: string): CallSaveDraft {
  if (!editable(d)) return d;
  return { ...d, note, noteEdited: true };
}

export function setTask(d: CallSaveDraft, task: FollowUp | null, on: boolean): CallSaveDraft {
  if (!editable(d)) return d;
  return withNote({ ...d, task, taskOn: on && Boolean(task?.title.trim()) });
}

export function changesToWrite(d: CallSaveDraft): RecordChange[] {
  return d.changes.filter((c) => c.include).map((c) => ({ slot: c.slot, label: c.label, value: c.value }));
}

export function canSaveCall(d: CallSaveDraft): boolean {
  return editable(d) && (changesToWrite(d).length > 0 || d.note.trim().length > 0 || (d.taskOn && Boolean(d.task?.title.trim())));
}

/** "Address updated", "Note added", "No task button in your CRM: the follow-up is in the note"… */
export function describeResult(r: UpdateRecordResult): CallSaveDraft["results"] {
  const out: CallSaveDraft["results"] = [];
  const say = (part: "fields" | "task" | "note", p: PartResult, done: string, other: string) => {
    if (p.status === "skipped") return;
    out.push({ part, status: p.status, text: p.status === "done" ? (p.message ? `${done} ${p.message}` : done) : (p.message ?? other) });
  };
  say("fields", r.fields, r.fields.written.length ? `Updated ${r.fields.written.join(", ")}.` : "Fields updated.", "Fields not updated.");
  say("task", r.task, "Follow-up task added.", "Task not added.");
  say("note", r.note, "Call note added.", "Note not added.");
  return out;
}

/** What to send to the CRM now: only the parts not saved yet. */
export function saveRequest(d: CallSaveDraft): { changes: RecordChange[]; note: string | null; task: FollowUp | null } {
  return {
    changes: d.done.fields ? [] : changesToWrite(d),
    note: d.done.note || !d.note.trim() ? null : d.note.trim(),
    task: d.done.task || !d.taskOn || !d.task?.title.trim() ? null : d.task,
  };
}

/** Saved when every part the broker asked for is in the CRM; otherwise it stays editable to retry. */
export function afterSave(d: CallSaveDraft, r: UpdateRecordResult): CallSaveDraft {
  const fresh = describeResult(r);
  const parts = new Set(fresh.map((x) => x.part));
  const results = [...d.results.filter((x) => !parts.has(x.part)), ...fresh];
  const failed = fresh.some((x) => x.status === "failed");
  return {
    ...d,
    status: failed ? "failed" : "saved",
    results,
    done: {
      fields: d.done.fields || r.fields.status === "done",
      task: d.done.task || r.task.status === "done",
      note: d.done.note || r.note.status === "done",
    },
    message: failed ? "Part of it didn't save. Check your CRM, fix what's needed, and save again." : null,
  };
}
