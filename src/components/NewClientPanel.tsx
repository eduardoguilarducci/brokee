import { useEffect, useRef, useState } from "react";
import { canSave, draftName, missingRequired, requiredFields, type DraftField, type NewClientDraft } from "../crm/newContact";

type Props = {
  draft: NewClientDraft;
  /** The call has ended: the broker can now type what the call didn't cover. */
  ended: boolean;
  onEdit: (key: string, value: string) => void;
  onSave: () => void;
};

function sourceLabel(f: DraftField): string {
  if (!f.value) return "";
  if (f.source === "edited") return "edited";
  if (f.source === "dialed") return "dialed";
  return f.heardAt ? `heard ${f.heardAt}` : "heard";
}

function Row({ field, fresh, canEdit, onEdit }: { field: DraftField; fresh: boolean; canEdit: boolean; onEdit: (v: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(field.value ?? "");
  const inputRef = useRef<HTMLInputElement & HTMLSelectElement>(null);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      if (inputRef.current && "select" in inputRef.current && field.kind !== "select") inputRef.current.select();
    }
  }, [editing, field.kind]);

  const start = () => {
    setText(field.value ?? "");
    setEditing(true);
  };
  const commit = () => {
    setEditing(false);
    if (text.trim() !== (field.value ?? "")) onEdit(text);
  };

  const ok = Boolean(field.value);
  const cls = ["new-client-row", ok ? "is-ok" : "", fresh ? "is-fresh" : ""].filter(Boolean).join(" ");
  return (
    <li className={cls}>
      <span className="new-client-mark" aria-label={ok ? "Filled" : "Missing"} />
      <span className="new-client-label">
        {field.label}
        {field.required ? null : <i>optional</i>}
      </span>
      {editing ? (
        field.kind === "select" ? (
          <select
            ref={inputRef}
            className="new-client-input"
            aria-label={field.label}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setEditing(false);
            }}
          >
            <option value="">—</option>
            {field.options.map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        ) : (
          <input
            ref={inputRef}
            className="new-client-input"
            aria-label={field.label}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit();
              if (e.key === "Escape") setEditing(false);
            }}
          />
        )
      ) : (
        <span className="new-client-value" title={field.value ?? undefined}>
          {field.value ??
            (field.required
              ? field.question
                ? `listening… ask: "${field.question}"`
                : "listening…"
              : field.defaultValue
                ? `not said · your CRM will put ${field.defaultValue}`
                : "not said, left blank")}
        </span>
      )}
      {!editing && canEdit && (ok || field.required) ? (
        <button type="button" className="new-client-edit" aria-label={`${ok ? "Edit" : "Add"} ${field.label}`} onClick={start}>
          {ok ? "Edit" : "Add"}
        </button>
      ) : (
        <span />
      )}
      <span className="new-client-at">{sourceLabel(field)}</span>
    </li>
  );
}

/**
 * I-21: the caller isn't in the CRM. A silent checklist of the CRM's own New
 * contact fields that ticks off as the customer says them; the broker can fix
 * any value, and only the broker's Save writes the client into the CRM.
 */
export function NewClientPanel({ draft, ended, onEdit, onSave }: Props) {
  const required = requiredFields(draft);
  const missing = missingRequired(draft);
  const have = required.length - missing.length;
  const complete = missing.length === 0;
  const saving = draft.status === "saving";
  const editable = draft.status === "collecting";
  const fresh = new Set(draft.fresh);
  const name = draftName(draft);

  return (
    <section className="new-client no-drag" aria-label="New client draft">
      <div className="new-client-head">
        <b className="new-client-title">New client · {name ?? "caller"}</b>
        <span className="new-client-src">Held in Amor</span>
        <span className="new-client-count">
          {have} of {required.length} required
        </span>
      </div>
      <p className="new-client-note">
        Not in your CRM by phone, name or email. I fill these from your CRM's New contact form as the caller says them;
        nothing is written to your CRM until you press Save.
        {required.some((f) => f.requiredBy === "model")
          ? " I read your CRM's form and picked what a usable record needs."
          : required.some((f) => f.requiredBy === "amor")
            ? " Your CRM doesn't mark any field as required, so I ask for name, phone and email."
            : null}
      </p>
      <ul className="new-client-list">
        {draft.fields.map((f) => (
          <Row
            key={f.key}
            field={f}
            fresh={fresh.has(f.key)}
            // During the call the broker asks the customer; only filled values get "Edit".
            canEdit={editable && (Boolean(f.value) || ended)}
            onEdit={(v) => onEdit(f.key, v)}
          />
        ))}
      </ul>
      <div className={`new-client-missing${complete ? " is-done" : ""}`} aria-live="polite">
        {complete ? (
          "All required fields heard. Check them, then save."
        ) : (
          <>
            Still missing: <b>{missing.map((f) => f.label).join(", ")}</b>
          </>
        )}
      </div>
      {draft.message ? (
        <p className="new-client-error" role="alert">
          {draft.message}
        </p>
      ) : null}
      <div className="new-client-actions">
        <button type="button" className="btn primary" disabled={!canSave(draft)} onClick={onSave}>
          {saving ? "Saving…" : "Save to CRM"}
        </button>
        <span className="new-client-hint">Only you can save.</span>
      </div>
    </section>
  );
}
