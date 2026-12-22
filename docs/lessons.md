# Amor Lesson format

Amor learns a task from one bounded demonstration, then keeps a skill the user has reviewed. The format is three artifacts. Capture, Learn, and playback all read and write the same contracts in [`src/lessons/`](../src/lessons/).

Finding tasks in several days of ordinary work is a separate feature that produces the same lessons: see [workday-learning.md](./workday-learning.md). A searchable screen memory (Recall, Screenpipe) is out of scope. Screenpipe’s license blocks copying its code. Clicky, OpenBot `main` (PolyForm), and Grok Bot’s private pipeline are references only — reimplement ideas, do not vendor their source.

## Artifacts

1. **Trace** — what happened. Append-only. Never rewritten by the model.
2. **Lesson** — the trace cut into steps, redacted, with descriptions and parameter candidates. The user edits this.
3. **Skill** — the approved lesson, ready to run. Status moves `draft` → `reviewed` → `tested`.

Learning reads the trace and writes lesson descriptions. Approval freezes a skill. Playback reads the skill and may append a run note. It does not mutate the trace.

## Cloud catalog (source of truth)

The saved lesson lives on the Voicee hub, same ownership as bots (`bots.json` + `/api/v1/bots`).

| Role | Responsibility |
|------|----------------|
| Hub | Saved copy under `data/lessons.json` + `data/lessons/<id>/` |
| Desktop | Capture spool + cache under `~/OpenBot/Shared/lessons/<id>/` |
| Model | Never a store — only an explicit Learn consumer of downscaled frames |

Creates, stop-save, approve, status updates, and deletes are **cloud-first**, then mirrored into the cache. `updatedAt` + `revision` decide the winner (same idea as [`botCatalogSync.ts`](../src/state/botCatalogSync.ts)). A lesson that exists only on one Mac is not saved yet.

### Hub layout

```text
data/bots.json
data/lessons.json
data/lessons/<lessonId>/
  trace.json
  events.jsonl
  narration.jsonl
  lesson.json
  skill.json          # after approval
  skill.md
  frames/
    0007-before.webp
    0007-after.webp
```

### Routes

Same Bearer token as bots (`VOICEE_API_TOKEN`):

| Method | Path | Purpose |
|--------|------|---------|
| `GET` | `/api/v1/lessons` | Catalog index |
| `GET` | `/api/v1/lessons/{id}` | Lesson documents (+ skill if present) |
| `PUT` | `/api/v1/lessons/{id}` | Create/replace JSON documents; bump revision |
| `PUT` | `/api/v1/lessons/{id}/frames/{name}` | One WebP |
| `DELETE` | `/api/v1/lessons/{id}` | Directory + index row |

The cache adds `sync.json` (`revision`, `syncedAt`, `pending`). Discard deletes the hub record first, then the cache.

## Trace events

One JSON object per line in `events.jsonl`. Zod-validated on read. Unknown `type` values are preserved and ignored by the segmenter.

Meaningful types: `app.focus`, `browser.navigate`, `pointer.click` / `double` / `right` / `drag` / `scroll`, `text.input`, `key.press`, `narration.segment`, `marker`.

Pointer and text payloads may carry a structural **target** (role, name, selector or AX id) and a **frame** ref. Click circles are not painted into `frames/` — review UI and playback prompts draw annotations from coordinates.

**Redaction at capture.** Password fields, payment numbers, and government-id shapes become `{ redacted: true, kind }` with no plaintext. Insurance task PII stays until the lesson marks it as a parameter; frames leave the machine only on Learn.

**Cap.** `maxDurationMs` is 600_000 (10 minutes). Stop at the cap finalizes like a manual stop, then uploads.

## Lesson segmentation

Deterministic (`buildLesson` in [`src/lessons/segment.ts`](../src/lessons/segment.ts)). New step on app change, site-host change, or marker. Narration attaches to the step whose time span contains it. Parameter candidates come from a “value changes” marker followed by typed text, or from an explicit pin.

A lesson that cites an `eventSeq` missing from the trace is rejected (`assertLessonEventSeqs`).

## Skill

Approval writes `skill.json` and generates `skill.md` ([Agent Skills](https://agentskills.io/specification) frontmatter). Changing values appear as `{{param}}` tokens only — demonstrated literals are not written into the markdown body.

Playback (later slice):

1. Load the skill (cache, or download hub revision).
2. Fill tokens from the user request.
3. For each step on Navigator: live `snapshot` / `act`; resolve selector → role+name → vision → scaled coordinates.
4. Adaptive means the control may move; it does not invent a different workflow.
5. Redacted secrets are never replayed.
6. Images sent to a model are downscaled to 1280×720 (aspect preserved, never upscaled); the prompt states the exact pixel size of the bytes sent.

Desktop capture and Run require Screen Recording and Accessibility on **Amor.app**, plus a model configured in Settings (`AMOR_LLM_*` or the Settings Model section). **Run** is a Amor-owned tool loop (`amor_desktop` accessibility snapshot/act + `openbot_browser`); it does not launch Codex Computer Use.app or a local Codex/Claude CLI.

Dev reuses a stable `~/Applications/Amor.app` (does not wipe it every launch — that orphaned TCC grants). The executable is renamed to `Amor` so Privacy can show Amor; macOS may still label an older row **Electron** — enable that toggle. After enabling, **fully quit and reopen**, then **Recheck permissions**. Fallback: `VOICEE_USE_STOCK_ELECTRON=1`.

Recording, Learn, discard, Run, and failed steps must **not** hang up a Voicee call.

## Package map

| Module | Role |
|--------|------|
| [`src/lessons/schema.ts`](../src/lessons/schema.ts) | Zod contracts |
| [`src/lessons/redact.ts`](../src/lessons/redact.ts) | Capture-time redaction |
| [`src/lessons/segment.ts`](../src/lessons/segment.ts) | Trace → lesson |
| [`src/lessons/skillMarkdown.ts`](../src/lessons/skillMarkdown.ts) | skill.json → skill.md |
| [`src/lessons/paths.ts`](../src/lessons/paths.ts) | Hub + cache path helpers |
| [`src/state/lessonCatalogSync.ts`](../src/state/lessonCatalogSync.ts) | `reconcile` / `putLessonCloudFirst` / `flushPending` |
| [`electron/macPermissions.ts`](../electron/macPermissions.ts) | Screen Recording + Accessibility probes (nothing to grant on Windows) |
| [`electron/desktopLessonCapture.ts`](../electron/desktopLessonCapture.ts) | `desktopCapturer` frames + global input hooks |
| [`electron/lessonRecorder.ts`](../electron/lessonRecorder.ts) | Desktop capture spool → lesson + mechanical skill |
| [`electron/localLessonCache.ts`](../electron/localLessonCache.ts) | FS `LocalLessonCache` under Shared/lessons |
| [`electron/lessonUpload.ts`](../electron/lessonUpload.ts) | Local catalog fallback helpers |
| [`src/lessons/mechanicalSkill.ts`](../src/lessons/mechanicalSkill.ts) | Draft skill from segmented lesson |
| [`src/lessons/modelSettings.ts`](../src/lessons/modelSettings.ts) | Settings + env model config for Run |
| [`electron/desktopControl.ts`](../electron/desktopControl.ts) | `amor_desktop` AX snapshot / act |
| [`electron/lessonRunner.ts`](../electron/lessonRunner.ts) | API tool loop for lesson playback |
| [`src/workspaces/LessonsWorkspace.tsx`](../src/workspaces/LessonsWorkspace.tsx) | Right-rail Lessons UI |

## Entry point

Open the panel → **Lessons** on the middle rail (after Navigator, magenta GraduationCap). On a Mac, grant Screen Recording + Accessibility on Amor.app. Configure a model in **Settings**, Start, demonstrate on the desktop, Stop to upload to `/api/v1/lessons` (includes a mechanical `skill.md`). **Run** replays through Amor’s desktop + browser tools. Learn / skill approval polish remain later slices.
