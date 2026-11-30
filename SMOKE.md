# voicee-agent smoke checklist

## Guard — Voicee intact

- [ ] Companion UI work does not casually rewrite Go; hub/WebRTC deploy changes are intentional (see Go `AGENTS.md`).
- [ ] Go backend starts from intact tree: `cd ../voicee/app/voicee && make dev` (or spawn via `VOICEE_SPAWN_BACKEND=1`).
- [ ] Remote hub: `VOICEE_SPAWN_BACKEND=0` + `VOICEE_API_TOKEN` + MEDIA badge when `AUDIO_ADAPTER=webrtc` (see `docs/deploy/hostinger.md`).

## Fork pin

- [ ] `../openbot-apache` at commit `e9cae2ac7c83936a6e7d22c820e9d7ec0726d880` (`OPENBOT_PIN.md`).
- [ ] No PolyForm / `main` merge in the fork.

## App boot

- [ ] `npm install && npm run build:electron` succeeds.
- [ ] `npm run dev` opens the floating companion.
- [ ] Full-access consent banner appears; dismiss works.
- [ ] Backend health: status dot green when Go is on `:8080`.

## Browser (BrowserHost)

- [ ] Ask the agent: `open https://example.com`.
- [ ] Real page appears in the companion browser slot (`persist:openbot-browser`).
- [ ] Overlay bounds track the slot when resized.

## Agents + queue

- [ ] Composer messages go to OpenBot `sendMessage` (not Voicee `/api/v1/agent/turn`).
- [ ] Agent reply streams into chat via IPC events.
- [ ] Codex and/or Claude CLI status healthy for at least one provider.

## Telephony tools (Voicee REST intact)

- [ ] `call +5511999998888` (or dial chip) creates a call via Go.
- [ ] Mute / unmute from UI hits Voicee REST.
- [ ] Hangup from UI ends the call.
- [ ] Agent `voicee.active_status` / `search_contacts` return JSON from Go.

## Cancel ≠ hangup

- [ ] Start a call, then start a long agent turn.
- [ ] Press ✕ (interrupt) — agent stops; **call remains active**.
- [ ] Only explicit hangup / `voicee.hangup` ends the call.

## Parallel original companion

- [ ] Original Voicee desktop still launches independently for voice regression.
