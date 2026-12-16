# Companion → Hostinger hub

The telephony backend is Voicee Go. Full VPS steps live in the Go tree:

- [voicee/app/voicee/docs/deploy/hostinger.md](../../../voicee/app/voicee/docs/deploy/hostinger.md)
- Smoke: [SMOKE-VPS.md](../../../voicee/app/voicee/docs/deploy/SMOKE-VPS.md)
- Mobile contract: [mobile-media-contract.md](../../../voicee/app/voicee/docs/deploy/mobile-media-contract.md)

## Companion `.env` for remote hub

```bash
VOICEE_BACKEND_URL=https://voicee.example.com
VOICEE_SPAWN_BACKEND=0
VOICEE_API_TOKEN=<same as API_TOKEN on the VPS>
```

Do not spawn a local Go process when using the hub. Mic/speaker attach automatically when the hub reports `audioAdapter=webrtc`.

### Bot catalog

Companions sync agent definitions via `/api/v1/bots` (same Bearer `VOICEE_API_TOKEN`). Hub file: `bots.json` beside the Go calls storage directory. Use **Settings → Manage agents** (or toolbar create) so creates/edits/deletes go cloud-first, then mirror into the local OpenBot BotStore. Runtime turns remain on each desktop for now.

### Lesson catalog

Amor lessons sync via `/api/v1/lessons` (same Bearer). Hub files: `lessons.json` + `lessons/<id>/` beside `bots.json`. Stop / approve / delete are cloud-first; `~/OpenBot/Shared/lessons` is the desktop cache. See [docs/lessons.md](../lessons.md).
