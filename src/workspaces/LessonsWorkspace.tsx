import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  BookmarkPlus,
  CircleStop,
  Play,
  Plus,
  Settings2,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { Badge, Button, EmptyState, StatusIndicator } from "../components/ui";
import type { CatalogLesson } from "../api/client";
import { formatDuration } from "../hotui";
import type { Lesson } from "../lessons/schema";
import { MAX_LESSON_DURATION_MS } from "../lessons/schema";
import { WorkdayLearning } from "./WorkdayLearning";

export type LessonCapturePhase = "idle" | "recording" | "saving" | "error";

export type LessonPermissions = {
  screenRecording: boolean;
  accessibility: boolean;
  screenStatus?: string;
  accessibilityStatus?: string;
  screenCaptureProbeOk?: boolean;
};

type Props = {
  catalog: CatalogLesson[];
  capture: LessonCapturePhase;
  activeLessonId: string | null;
  title: string;
  onTitleChange: (title: string) => void;
  elapsedMs: number;
  eventCount: number;
  lastLesson: Lesson | null;
  lastError: string | null;
  pendingUpload: boolean;
  permissions: LessonPermissions;
  permissionHint?: string | null;
  tccAppName?: string;
  busy?: boolean;
  runningLessonId?: string | null;
  onStart: () => void;
  onStop: () => void;
  onDiscard: () => void;
  onMarker: () => void;
  onRefresh: () => void;
  onRun: (lessonId: string, values?: Record<string, string>) => void;
  onCancelRun?: () => void;
  onRequestScreenRecording: () => void;
  onRequestAccessibility: () => void;
  onShowPermissionAppInFinder: () => void;
  onRecheckPermissions: () => void;
  amorAppPath?: string | null;
};

function badgeTone(status: CatalogLesson["status"]): "default" | "success" | "info" | "danger" {
  switch (status) {
    case "tested":
      return "success";
    case "reviewed":
      return "info";
    case "draft":
      return "danger";
    case "captured":
      return "default";
    default: {
      const _exhaustive: never = status;
      return _exhaustive;
    }
  }
}

/** Only macOS asks for permission to see and use other apps. */
const isMac = /mac/i.test(navigator.platform);

export function LessonsWorkspace({
  catalog,
  capture,
  activeLessonId,
  title,
  onTitleChange,
  elapsedMs,
  eventCount,
  lastLesson,
  lastError,
  pendingUpload,
  permissions,
  permissionHint = null,
  busy = false,
  runningLessonId = null,
  onStart,
  onStop,
  onDiscard,
  onMarker,
  onRefresh,
  onRun,
  onCancelRun,
  onRequestScreenRecording,
  onRequestAccessibility,
  onShowPermissionAppInFinder,
  onRecheckPermissions,
  amorAppPath = null,
}: Props) {
  const recording = capture === "recording";
  const saving = capture === "saving";
  const [coachActive, setCoachActive] = useState(false);
  /** HotUI clock — poll main from this workspace only, not the Domain session. */
  const [liveElapsedMs, setLiveElapsedMs] = useState(elapsedMs);
  const [liveEventCount, setLiveEventCount] = useState(eventCount);
  /** A lesson with values that change asks for them before it runs. */
  const [asking, setAsking] = useState<{ id: string; names: string[]; values: Record<string, string> } | null>(null);
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;

  useEffect(() => {
    if (!recording) {
      setLiveElapsedMs(elapsedMs);
      setLiveEventCount(eventCount);
      return;
    }
    if (!window.voiceeAgent?.lessonStatus) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const status = await window.voiceeAgent!.lessonStatus();
        if (cancelled) return;
        setLiveElapsedMs(status.elapsedMs);
        setLiveEventCount(status.eventCount);
        if (status.phase === "stopped") onStopRef.current();
      } catch {
        /* ignore poll errors */
      }
    };
    void tick();
    const id = window.setInterval(() => void tick(), 500);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [recording, elapsedMs, eventCount]);

  async function run(id: string) {
    let names: string[] = [];
    try {
      const skill = await window.voiceeAgent?.lessonGetSkill?.({ lessonId: id });
      names = [...new Set([...(skill?.skillMarkdown ?? "").matchAll(/\{\{([a-zA-Z0-9_]+)\}\}/g)].map((m) => m[1]!))];
    } catch {
      /* the run itself reports a missing skill */
    }
    if (names.length) setAsking({ id, names, values: {} });
    else onRun(id);
  }

  function openScreenRecording() {
    setCoachActive(true);
    onRequestScreenRecording();
  }

  function openAccessibility() {
    setCoachActive(true);
    onRequestAccessibility();
  }
  const permsReady = permissions.screenRecording && permissions.accessibility;

  const statusTone =
    recording || saving || runningLessonId
      ? "busy"
      : capture === "error"
        ? "bad"
        : "idle";

  return (
    <div className="lessons-workspace no-drag">
      <header className="lessons-workspace-header">
        <div>
          <h1 className="home-greeting-title">Lessons</h1>
          <p className="sub">
            Demonstrate a task on your computer. Stop to save it, then Run so Amor drives the
            desktop with its own tools and the model from Settings.
          </p>
        </div>
        <StatusIndicator
          tone={statusTone}
          label={
            recording
              ? "Recording"
              : saving
                ? "Saving"
                : runningLessonId
                  ? "Running"
                  : capture === "error"
                    ? "Save failed"
                    : "Idle"
          }
        />
      </header>

      {isMac ? <section className="lessons-capture" aria-label="Desktop permissions">
        <div className="lessons-catalog-heading">
          <h2 className="home-section-title">Desktop control</h2>
          <Badge tone={permsReady ? "success" : "danger"}>
            {permsReady ? "Ready" : "Setup required"}
          </Badge>
        </div>
        <p className="sub">
          Grant Screen Recording + Accessibility for <strong>Amor.app</strong> only. In System
          Settings click <strong>+</strong>, choose Amor.app, turn it on, then quit/reopen if
          macOS asks. Configure the lesson model under Settings before Run.
        </p>
        <p className="sub" aria-live="polite">
          Status: screen={permissions.screenStatus || (permissions.screenRecording ? "granted" : "off")}
          {permissions.screenCaptureProbeOk ? " (capture probe ok)" : ""} · accessibility=
          {permissions.accessibilityStatus ||
            (permissions.accessibility ? "granted" : "off")}
        </p>
        <div className="lessons-actions">
          <Button
            variant="primary"
            disabled={permissions.screenRecording}
            onClick={openScreenRecording}
          >
            <Settings2 aria-hidden size={16} />
            {permissions.screenRecording ? "Screen Recording on" : "Open Screen Recording"}
          </Button>
          <Button disabled={permissions.accessibility} onClick={openAccessibility}>
            <Settings2 aria-hidden size={16} />
            {permissions.accessibility ? "Accessibility on" : "Open Accessibility"}
          </Button>
          <Button onClick={onRecheckPermissions}>
            <ShieldCheck aria-hidden size={16} />
            Recheck
          </Button>
        </div>
        {!permsReady ? (
          <div
            className={`lessons-perm-coach${coachActive ? " is-active" : ""}`}
            aria-label="Add Amor from the System Settings window"
          >
            <div className="lessons-perm-coach-row">
              <div className="lessons-perm-add">
                <span className="lessons-perm-add-plus" aria-hidden>
                  <Plus size={16} strokeWidth={2.25} />
                </span>
                <span className="lessons-perm-add-copy">
                  <strong>Click + in Settings</strong>
                  <span className="sub">Choose Amor.app, then turn it on</span>
                </span>
              </div>

              <div className="lessons-perm-coach-egress" aria-hidden>
                <span className="lessons-perm-coach-beam" />
                <ArrowUpRight className="lessons-perm-coach-arrow" size={22} strokeWidth={2.25} />
              </div>
            </div>
            <p className="lessons-perm-coach-caption sub">
              {coachActive
                ? "Settings is open. Click + under the list in that window and choose Amor.app."
                : "Open Settings, then use + in that window. A drag from this window does not add the app."}
            </p>
            <ol className="lessons-step-list sub">
              <li>
                <strong>Open Screen Recording</strong> (or Accessibility).
              </li>
              <li>
                Click <strong>+</strong> under the list, choose <strong>Amor.app</strong>, and
                turn the switch on.
              </li>
              <li>
                Quit Amor (Cmd+Q), run <code>npm run dev</code>, then Recheck.
              </li>
            </ol>
            <button
              type="button"
              className="lessons-perm-finder-link"
              onClick={onShowPermissionAppInFinder}
            >
              Prefer Finder? Show Amor.app
              {amorAppPath ? ` (${amorAppPath})` : ""}
            </button>
          </div>
        ) : null}
        {!permsReady && permissionHint ? (
          <p className="sub lessons-permission-hint">{permissionHint}</p>
        ) : null}
      </section> : null}

      <WorkdayLearning permsReady={permsReady} busy={recording || saving || !!runningLessonId} onSaved={onRefresh} />

      <section className="lessons-capture" aria-label="Capture controls">
        <label className="lessons-field-label" htmlFor="lesson-title">
          Lesson title
        </label>
        <input
          id="lesson-title"
          className="lessons-title-input"
          value={title}
          disabled={recording || saving}
          onChange={(e) => onTitleChange(e.target.value)}
          placeholder="e.g. Pull carrier quote"
        />

        {recording ? (
          <div className="lessons-recording-meta" aria-live="polite">
            <span>
              {formatDuration(liveElapsedMs)} / {formatDuration(MAX_LESSON_DURATION_MS)}
            </span>
            <span>{liveEventCount} events</span>
            {activeLessonId ? <code>{activeLessonId}</code> : null}
          </div>
        ) : null}

        <p className="sub lessons-hint">
          Work anywhere on your screen. The companion stays out of the way — do not rely on
          Navigator for this capture.
        </p>

        <div className="lessons-actions">
          {!recording ? (
            <Button
              variant="primary"
              disabled={busy || saving || !permsReady}
              onClick={onStart}
            >
              <Play aria-hidden size={16} /> Start lesson
            </Button>
          ) : (
            <>
              <Button variant="primary" disabled={saving} onClick={onStop}>
                <CircleStop aria-hidden size={16} /> Stop
              </Button>
              <Button disabled={saving} onClick={onMarker}>
                <BookmarkPlus aria-hidden size={16} /> Marker
              </Button>
              <Button variant="danger" disabled={saving} onClick={onDiscard}>
                <Trash2 aria-hidden size={16} /> Discard
              </Button>
            </>
          )}
          <Button disabled={recording || saving} onClick={onRefresh}>
            {pendingUpload ? "Retry upload" : "Refresh"}
          </Button>
        </div>

        {lastError ? <p className="agents-delete-hint">{lastError}</p> : null}
        {pendingUpload ? (
          <p className="sub">
            Saved locally — hub upload pending. Use Retry upload when the hub is reachable.
          </p>
        ) : null}
      </section>

      {lastLesson ? (
        <section className="lessons-summary" aria-label="Last lesson summary">
          <h2 className="home-section-title">Last capture</h2>
          <p className="sub">
            {lastLesson.stats.stepCount} steps · {lastLesson.stats.eventCount} events ·{" "}
            {lastLesson.stats.frameCount} frames
          </p>
          <ol className="lessons-step-list">
            {lastLesson.steps.map((step) => (
              <li key={step.index}>
                <strong>{step.summary}</strong>
                {step.narration ? <span className="sub"> — {step.narration}</span> : null}
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section className="lessons-catalog" aria-label="Lesson catalog">
        <div className="lessons-catalog-heading">
          <h2 className="home-section-title">Saved lessons</h2>
          <Badge>{catalog.length}</Badge>
        </div>
        {catalog.length === 0 ? (
          <EmptyState
            title="No lessons yet"
            description="Grant desktop permissions, start a lesson, demonstrate the task, then stop. Local captures stay under Saved lessons even if hub upload is still pending — then use Run."
          />
        ) : (
          <ul className="lessons-catalog-list">
            {catalog.map((item) => (
              <li key={item.id} className="lessons-catalog-item">
                <div>
                  <p className="lessons-catalog-title">{item.title}</p>
                  <p className="sub">
                    {item.stepCount} steps · {formatDuration(item.durationMs)} · rev{" "}
                    {item.revision}
                  </p>
                </div>
                <div className="lessons-actions">
                  <Badge tone={badgeTone(item.status)}>{item.status}</Badge>
                  {runningLessonId === item.id && onCancelRun ? (
                    <Button onClick={() => onCancelRun()}>Cancel</Button>
                  ) : (
                    <Button
                      variant="primary"
                      disabled={!permsReady || recording || saving || busy || !!runningLessonId}
                      onClick={() => void run(item.id)}
                    >
                      <Play aria-hidden size={16} />
                      Run
                    </Button>
                  )}
                </div>
                {asking?.id === item.id ? (
                  <form
                    className="lessons-run-inputs"
                    onSubmit={(e) => {
                      e.preventDefault();
                      onRun(asking.id, asking.values);
                      setAsking(null);
                    }}
                  >
                    {asking.names.map((name) => (
                      <label key={name} className="lessons-field-label">
                        {name.replace(/_/g, " ")}
                        <input
                          className="lessons-title-input"
                          value={asking.values[name] ?? ""}
                          onChange={(e) =>
                            setAsking({ ...asking, values: { ...asking.values, [name]: e.target.value } })
                          }
                        />
                      </label>
                    ))}
                    <p className="sub">Leave a field empty to skip it.</p>
                    <div className="lessons-actions">
                      <Button variant="primary" type="submit">
                        <Play aria-hidden size={16} /> Run with these
                      </Button>
                      <Button type="button" onClick={() => setAsking(null)}>
                        Cancel
                      </Button>
                    </div>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
