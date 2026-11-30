# voicee-agent

Electron **43** MVP companion that keeps **Voicee Go intact** and imports the **OpenBot Apache v0.1.11** runtime from a sibling folder.

```text
projects/personal/
  voicee/app/voicee/     # INTACT — Go SIP/STT/REST/WS (do not edit for this MVP)
  openbot-apache/        # Fork pin e9cae2ac… (Apache-2.0 runtime library)
  voicee-agent/          # This app
```

## What it does

| Layer | Source |
|-------|--------|
| Agents (Codex + Claude), queue, mailbox | `openbot-apache` `AgentService` |
| Local browser automation | `openbot-apache` `BrowserHost` (`persist:openbot-browser`) |
| Telephony dial/mute/hangup/contacts | Voicee Go REST via `voicee.*` tools |
| Companion UI | Copy adapted under `src/` (not the original desktop) |

**Invariant:** cancelling an agent turn does **not** hang up a call. Mute/hangup use Voicee REST from the UI or explicit `voicee.hangup`.

## Prerequisites

1. **Node ≥ 22** and npm.
2. **Voicee Go** tree at `../voicee/app/voicee` (or set `VOICEE_GO_ROOT`).
3. **Codex CLI** and/or **Claude Code CLI** installed and authenticated (OpenBot providers).
4. Sibling fork: `../openbot-apache` at tag `v0.1.11` (see that repo’s `OPENBOT_PIN.md`).

## Run

```bash
cd /Users/eduardoguilarducci/projects/personal/voicee-agent
npm install
npm run dev
```

Env knobs:

| Variable | Default | Meaning |
|----------|---------|---------|
| `VOICEE_BACKEND_URL` | `http://127.0.0.1:8080` | Intact Go API (or Hostinger HTTPS URL) |
| `VOICEE_SPAWN_BACKEND` | `1` | `0` = expect Go already up; `1` = `go run ./cmd/server` from intact tree |
| `VOICEE_API_TOKEN` | empty | Bearer token matching Go `API_TOKEN` on remote hubs |
| `VOICEE_GO_ROOT` | `../voicee/app/voicee` | Path to intact Voicee sources (read-only) |
| `VOICEE_RENDERER_URL` | `http://127.0.0.1:5174` | Vite HMR |

To use an already-running Voicee:

```bash
# terminal A — original Voicee, untouched
cd ../voicee/app/voicee && make dev

# terminal B
VOICEE_SPAWN_BACKEND=0 npm run dev
```

**Hostinger hub (CGNAT / multi-device):** deploy Go with `AUDIO_ADAPTER=webrtc` — see [docs/deploy/hostinger.md](./docs/deploy/hostinger.md) and the Go tree `docs/deploy/hostinger.md`.

## Full-access warning

Agents get browser control and `voicee.*` telephony tools. Only run on a machine where that consent is acceptable. The in-app banner must be acknowledged once per session.

## Design System

UI follows **Warm Intelligence**. Specs and adoption rules:

- [docs/design-system/README.md](./docs/design-system/README.md)
- Agent governance: [AGENTS.md](./AGENTS.md)

```bash
npm run lint:design-system   # block unauthorized hardcoded colors
npm run validate             # lint + typecheck + tests + build
```

## Smoke checklist

See [SMOKE.md](./SMOKE.md).

## License / attribution

- This app: UNLICENSED (private MVP).
- OpenBot runtime: Apache-2.0 — preserve `openbot-apache/LICENSE` + `NOTICE`.
- Do **not** pull OpenBot `main` (PolyForm) into the fork.
