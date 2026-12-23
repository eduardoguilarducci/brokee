import { useEffect, useState } from "react";
import { BookmarkPlus, CircleStop, Eye, Pause, Play, Sparkles, Trash2, X } from "lucide-react";
import { Badge, Button } from "../components/ui";
import type { LearnedView } from "../../electron/workdayService";
import type { WatchStatus } from "../../electron/workdayRecorder";

type Props = {
  permsReady: boolean;
  /** A lesson is being captured or run. */
  busy: boolean;
  onSaved: () => void;
};

function duration(seconds: number): string {
  return seconds < 90 ? `${seconds} s` : `${Math.round(seconds / 60)} min`;
}

function phaseBadge(s: WatchStatus): { tone: "default" | "success" | "info" | "danger"; text: string } {
  switch (s.phase) {
    case "recording":
      return s.held ? { tone: "info", text: "On hold" } : { tone: "danger", text: `Recording, day ${Math.max(1, s.day)} of ${s.targetDays}` };
    case "paused":
      return { tone: "info", text: "Paused" };
    case "ended":
      return { tone: "info", text: "Ready to learn" };
    case "learning":
      return { tone: "info", text: "Learning" };
    case "learned":
      return { tone: "success", text: "Learned" };
    case "idle":
      return { tone: "default", text: "Off" };
    default: {
      const _exhaustive: never = s.phase;
      return { tone: "default", text: _exhaustive };
    }
  }
}

/** Record a few days of work, then review the tasks Amor found in it. */
export function WorkdayLearning({ permsReady, busy, onSaved }: Props) {
  const api = window.voiceeAgent;
  const [status, setStatus] = useState<WatchStatus | null>(null);
  const [learned, setLearned] = useState<LearnedView[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [working, setWorking] = useState(false);
  const [confirming, setConfirming] = useState<"start" | "delete" | null>(null);
  const [privateDraft, setPrivateDraft] = useState<string | null>(null);

  const phase = status?.phase;
  useEffect(() => {
    if (!api?.watchStatus) return;
    let alive = true;
    const read = () =>
      void api.watchStatus().then(
        (s) => alive && setStatus(s),
        () => undefined,
      );
    read();
    const off = api.onWatchChanged((s) => alive && setStatus(s));
    const id = window.setInterval(read, 5000);
    return () => {
      alive = false;
      off();
      window.clearInterval(id);
    };
  }, [api]);

  useEffect(() => {
    if (phase !== "learned" || !api?.watchLearned) return;
    let alive = true;
    void api.watchLearned().then(
      (l) => alive && setLearned(l),
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [api, phase]);

  if (!api?.watchStatus || !status) return null;

  async function act(fn: () => Promise<unknown>) {
    setError(null);
    setConfirming(null);
    setWorking(true);
    try {
      await fn();
      setStatus(await api!.watchStatus());
    } catch (err) {
      // Electron prefixes errors from the main process; people only need the end.
      setError((err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (Error: )?/, ""));
    } finally {
      setWorking(false);
    }
  }

  const badge = phaseBadge(status);
  const on = phase === "recording" || phase === "paused";
  const deletesAt = status.rawDeletedAt && !status.rawDeleted ? new Date(status.rawDeletedAt).toLocaleDateString() : null;

  return (
    <section className="lessons-capture" aria-label="Learn from my work">
      <div className="lessons-catalog-heading">
        <h2 className="home-section-title">Learn from my work</h2>
        <Badge tone={badge.tone}>{badge.text}</Badge>
      </div>
      <p className="sub">
        Amor watches {status.targetDays} days of your work, finds the tasks you repeat, and turns them into
        workflows it can run for you.
      </p>
      <p className="sub">
        The recording is encrypted and stays on this computer. Amor keeps which field you filled, never what you
        typed. Pictures of the active window can show customer details; they are deleted a week after recording
        ends. To name the tasks, only their steps go to the model in Settings.
      </p>

      {phase !== "idle" ? (
        <div className="lessons-recording-meta" aria-live="polite">
          <span>{status.actions.toLocaleString()} actions</span>
          {status.rawDeleted ? <span>Recording deleted</span> : <span>{status.megabytes} MB of pictures</span>}
          {deletesAt ? <span>Deleted on {deletesAt}</span> : null}
        </div>
      ) : null}

      {confirming ? (
        <div role="alert" className="lessons-actions">
          <p className="sub">
            {confirming === "start"
              ? "This deletes the last recording and any found workflows you haven't saved."
              : "This deletes the recording and any found workflows you haven't saved. It can't be undone."}
          </p>
          <Button
            variant="danger"
            onClick={() =>
              void act(async () => {
                await (confirming === "start" ? api.watchStart() : api.watchDeleteAll());
                setLearned([]);
              })
            }
          >
            {confirming === "start" ? "Delete and start again" : "Delete everything"}
          </Button>
          <Button onClick={() => setConfirming(null)}>Keep it</Button>
        </div>
      ) : (
        <div className="lessons-actions">
          {!on && phase !== "learning" ? (
            <Button
              variant={phase === "ended" ? undefined : "primary"}
              disabled={!permsReady || busy || working}
              onClick={() => (phase === "idle" ? void act(() => api.watchStart()) : setConfirming("start"))}
            >
              <Eye aria-hidden size={16} /> {phase === "idle" ? `Record ${status.targetDays} days` : "Record again"}
            </Button>
          ) : null}
          {phase === "recording" ? (
            <Button disabled={working} onClick={() => void act(() => api.watchPause())}>
              <Pause aria-hidden size={16} /> Pause
            </Button>
          ) : null}
          {phase === "paused" ? (
            <Button variant="primary" disabled={working} onClick={() => void act(() => api.watchResume())}>
              <Play aria-hidden size={16} /> Resume
            </Button>
          ) : null}
          {on || ((phase === "ended" || phase === "learned") && !status.rawDeleted) ? (
            <Button
              variant={phase === "ended" ? "primary" : undefined}
              disabled={working}
              onClick={() => void act(async () => setLearned(await api.watchLearn()))}
            >
              {on ? <CircleStop aria-hidden size={16} /> : <Sparkles aria-hidden size={16} />}
              {on ? "Stop and learn now" : phase === "learned" ? "Learn again" : "Find my workflows"}
            </Button>
          ) : null}
          {(phase === "ended" || phase === "learned") && !status.rawDeleted ? (
            <Button disabled={working} onClick={() => void act(() => api.watchDeleteRaw())}>
              <Trash2 aria-hidden size={16} /> Delete recording
            </Button>
          ) : null}
          {phase !== "idle" ? (
            <Button variant="danger" onClick={() => setConfirming("delete")}>
              <Trash2 aria-hidden size={16} /> Delete everything
            </Button>
          ) : null}
        </div>
      )}

      {error ? <p className="agents-delete-hint" role="alert">{error}</p> : null}
      {status.note ? <p className="sub">{status.note}</p> : null}

      <label className="lessons-field-label" htmlFor="workday-private">
        Never record these apps or sites, separated by commas
      </label>
      <input
        id="workday-private"
        className="lessons-title-input"
        value={privateDraft ?? status.privateApps.join(", ")}
        placeholder="e.g. Messages, mybank.com"
        onChange={(e) => setPrivateDraft(e.target.value)}
        onBlur={() => {
          if (privateDraft === null) return;
          const apps = privateDraft.split(",");
          void act(async () => {
            setStatus(await api.watchSetPrivateApps({ apps }));
            setPrivateDraft(null);
          });
        }}
      />

      {phase === "learned" ? (
        learned.length ? (
          <ul className="lessons-catalog-list">
            {[...learned]
              .sort((a, b) => Number(a.looksLikeWork === false) - Number(b.looksLikeWork === false))
              .map((w) => (
                <FoundWorkflow
                  key={w.id}
                  workflow={w}
                  disabled={working}
                  showFrames={!status.rawDeleted}
                  onSave={(title) =>
                    void act(async () => {
                      setLearned((await api.watchSave({ id: w.id, title })).learned);
                      onSaved();
                    })
                  }
                  onDismiss={() => void act(async () => setLearned(await api.watchDismiss({ id: w.id })))}
                />
              ))}
          </ul>
        ) : (
          <p className="sub">
            Nothing left to review. Amor only lists tasks it saw at least three times.
          </p>
        )
      ) : null}
    </section>
  );
}

function FoundWorkflow({
  workflow: w,
  disabled,
  showFrames,
  onSave,
  onDismiss,
}: {
  workflow: LearnedView;
  disabled: boolean;
  showFrames: boolean;
  onSave: (title: string) => void;
  onDismiss: () => void;
}) {
  const [title, setTitle] = useState(w.title);
  const [open, setOpen] = useState(false);
  const [frames, setFrames] = useState<string[]>([]);
  const names = w.frames.join(",");

  useEffect(() => {
    if (!open || !showFrames || !names) return;
    let alive = true;
    void Promise.all(names.split(",").map((name) => window.voiceeAgent!.watchFrame({ name }).catch(() => null))).then(
      (all) => alive && setFrames(all.filter((f): f is string => !!f)),
    );
    return () => {
      alive = false;
    };
  }, [open, showFrames, names]);

  return (
    <li className="lessons-catalog-item">
      <input
        className="lessons-title-input"
        aria-label="Workflow name"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
      />
      <p className="sub">
        {w.description} Seen {w.runs} times on {w.days} {w.days === 1 ? "day" : "days"}, about{" "}
        {duration(w.medianSeconds)} each.
      </p>
      <div className="lessons-actions">
        {w.looksLikeWork === false ? <Badge>Probably not work</Badge> : null}
        {w.confidence === "low" ? <Badge tone="danger">Some buttons had no name</Badge> : null}
        <Button variant="primary" disabled={disabled || !w.canSave || !title.trim()} onClick={() => onSave(title)}>
          <BookmarkPlus aria-hidden size={16} /> Save as lesson
        </Button>
        <Button disabled={disabled} onClick={onDismiss}>
          <X aria-hidden size={16} /> Dismiss
        </Button>
      </div>
      <details className="workday-steps" onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary>{w.steps.length} steps</summary>
        <ol className="lessons-step-list">
          {w.steps.map((s, i) => (
            <li key={i} className={s.stop ? "workday-step-stop" : undefined}>
              {s.text} <span className="sub">{s.where}</span>
              {s.stop ? <span className="sub"> Amor stops here. You do this one.</span> : null}
            </li>
          ))}
        </ol>
        {frames.length ? (
          <div className="workday-frames">
            {frames.map((src, i) => (
              <img key={i} src={src} alt={`Screen during the task, picture ${i + 1}`} />
            ))}
          </div>
        ) : null}
      </details>
    </li>
  );
}
