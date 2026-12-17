import { useEffect, useRef, useState } from "react";
import { canSaveCall, type CallSaveDraft } from "../crm/callSave";
import type { CallChange, FollowUp } from "../crm/callChanges";

type Props = {
  draft: CallSaveDraft;
  onToggle: (key: string) => void;
  onEdit: (key: string, value: string) => void;
  onNote: (note: string) => void;
  onTask: (task: FollowUp | null, on: boolean) => void;
  onSave: () => void;
  onKeep: () => void;
  onReveal: () => void;
};

function ChangeRow({ change, locked, onToggle, onEdit }: { change: CallChange; locked: boolean; onToggle: () => void; onEdit: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(change.value);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) inputRef.current?.select();
  }, [editing]);
  const commit = () => {
    setEditing(false);
    if (text.trim() && text.trim() !== change.value) onEdit(text);
  };
  const id = `call-save-${change.key.replace(/[^a-z0-9]+/gi, "-")}`;
  return (
    <li className={`call-save-row${change.include ? " is-on" : ""}`}>
      <input id={id} type="checkbox" className="call-save-check" checked={change.include} disabled={locked} onChange={onToggle} />
      <label htmlFor={id} className="new-client-label">
        {change.label}
      </label>
      <span className="call-save-values">
        <span className="call-save-was">{change.crmValue ?? "empty in your CRM"}</span>
        <span aria-hidden="true">→</span>
        {editing ? (
          <input
            ref={inputRef}
            className="new-client-input"
            aria-label={`New ${change.label}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setEditing(false);
            }}
          />
        ) : (
          <b className="call-save-now" title={change.quote ? `Heard: "${change.quote}"` : undefined}>
            {change.value}
          </b>
        )}
      </span>
      {!editing && !locked ? (
        <button
          type="button"
          className="new-client-edit"
          aria-label={`Edit ${change.label}`}
          onClick={() => {
            setText(change.value);
            setEditing(true);
          }}
        >
          Edit
        </button>
      ) : (
        <span />
      )}
      {change.quote ? <span className="call-save-quote">“{change.quote}”</span> : null}
      {change.caution ? <span className="call-save-caution">{change.caution}</span> : null}
    </li>
  );
}

/**
 * Hang-up panel for an existing customer: what the customer said that differs
 * from their CRM record, a short call note and a follow-up task. One Save writes
 * them to the CRM; nothing is written before.
 */
export function CallSavePanel({ draft, onToggle, onEdit, onNote, onTask, onSave, onKeep, onReveal }: Props) {
  const locked = !(draft.status === "ready" || draft.status === "failed");
  const saving = draft.status === "saving";
  const finished = draft.status === "saved" || draft.status === "kept";
  const ticked = draft.changes.filter((c) => c.include).length;
  const task = draft.task ?? { title: "", due: null };

  return (
    <section className="new-client call-save no-drag" aria-label="Save this call to your CRM">
      <div className="new-client-head">
        <b className="new-client-title">Save this call · {draft.customerName}</b>
        <span className="new-client-src">{finished ? (draft.status === "saved" ? "Saved" : "In Amor") : "Held in Amor"}</span>
        <span className="new-client-count">
          {draft.changes.length ? `${ticked} of ${draft.changes.length} changes` : "No changes heard"}
        </span>
      </div>
      {!finished ? (
        <p className="new-client-note">
          {draft.changes.length
            ? "Heard on the call and different from the CRM record. Untick anything that's wrong. Nothing is written until you press Save."
            : "Nothing the customer said differs from the CRM record. Check the note and the follow-up, then save."}
        </p>
      ) : null}

      {draft.changes.length ? (
        <ul className="new-client-list">
          {draft.changes.map((c) => (
            <ChangeRow key={c.key} change={c} locked={locked} onToggle={() => onToggle(c.key)} onEdit={(v) => onEdit(c.key, v)} />
          ))}
        </ul>
      ) : null}

      <label className="call-save-field">
        <span className="call-section-title">Call note</span>
        <textarea className="call-save-text" rows={7} value={draft.note} disabled={locked} onChange={(e) => onNote(e.target.value)} />
      </label>

      <div className="call-save-task">
        <input
          id={`call-save-task-${draft.callId}`}
          type="checkbox"
          className="call-save-check"
          checked={draft.taskOn}
          disabled={locked || !task.title.trim()}
          onChange={(e) => onTask(task, e.target.checked)}
        />
        <label htmlFor={`call-save-task-${draft.callId}`} className="new-client-label">
          Follow-up
        </label>
        <input
          className="call-save-input"
          aria-label="Follow-up task"
          placeholder="e.g. Send the renewal quote"
          value={task.title}
          disabled={locked}
          onChange={(e) => onTask({ ...task, title: e.target.value }, Boolean(e.target.value.trim()))}
        />
        <input
          className="call-save-input call-save-date"
          type="date"
          aria-label="Due date"
          value={task.due ?? ""}
          disabled={locked}
          onChange={(e) => onTask({ ...task, due: e.target.value || null }, draft.taskOn)}
        />
      </div>

      {draft.results.length ? (
        <ul className="call-save-results" aria-live="polite">
          {draft.results.map((r) => (
            <li key={r.part} className={`is-${r.status}`}>
              {r.text}
            </li>
          ))}
        </ul>
      ) : null}
      {draft.message ? (
        <p className="new-client-error" role="alert">
          {draft.message}
        </p>
      ) : null}

      <div className="new-client-actions">
        {finished ? (
          <button type="button" className="btn" onClick={onReveal}>
            Show in data folder
          </button>
        ) : (
          <>
            <button type="button" className="btn primary" disabled={!canSaveCall(draft)} onClick={onSave}>
              {saving ? "Saving…" : draft.status === "failed" ? "Save the rest" : "Save to CRM"}
            </button>
            <button type="button" className="btn" disabled={saving} onClick={onKeep}>
              Keep in Amor only
            </button>
            <span className="new-client-hint">Only you can save.</span>
          </>
        )}
      </div>
    </section>
  );
}
