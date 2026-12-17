# Spec — Easy onboarding and CRM autofill on the live call

Status: draft for implementation · December 2026 · Roadmap items [I-14](../ROADMAP.md#i-14--easy-onboarding-email-code-verified-phone-microphone) and [I-15](../ROADMAP.md#i-15--crm-autofill-on-the-live-call-in-amors-browser) · Experiment [E8](../EXPERIMENTS.md#e8--embedded-browser-versus-screen-streaming-on-a-web-crm) · Decisions D-06 and D-07

This spec turns the December 2026 onboarding brainstorm into something buildable. The direction is decided, but the founder asked to **revisit it once implementation shows how it performs**. Experiment E8 is the checkpoint, and the "Revisit" notes say what would change.

## 1. The moment we are building toward

> A broker calls a customer, sees the transcript live, and the customer's details appear in their CRM without being typed.

Everything in this spec serves that moment. Onboarding exists to get a broker there with as little setup as possible. The CRM flow exists to make it real.

**Success looks like:** a new broker downloads Amor, finishes onboarding in under 3 minutes, places a call the same session, and sees their CRM record found and updated during the call.

## 2. Decisions this spec rests on

| ID | Decision | Status | Revisit when |
|---|---|---|---|
| D-06 | Every broker's CRM is a **web** application. The CRM link is set in **Settings**, not during onboarding. | Decided by the founder, 2026-12-16 | Shadowing (I-02, E1) finds brokers on a desktop-only agency system |
| D-07 | CRM work runs in **Amor's own embedded browser**, driven through the page structure, with recorded lookups that replay without a model. It borrows Freefall's and Opensky's speed techniques, not their screen streaming. Freefall and Opensky stay for work outside the CRM (L-04). | Decided by the founder, 2026-12-16, to revisit during implementation | E8 shows screen streaming is clearly faster or the embedded browser can't read the pilot CRMs |

**Why D-07.** For a web page, the model's own time (about a second per decision) is the same either way. Screen streaming adds frame capture, pixel reading and synthetic mouse and keyboard input on top. Freefall's own benchmark assumes a frame about 150 ms after each change and the element table 100 ms after that. Amor's browser reads the page's structure directly, acts in-process in milliseconds, and knows exactly when a CRM page has finished loading. Only the CRM tab is ever sent to a model, never the whole screen. And the broker grants no macOS Accessibility or Screen Recording permission for this path.

**What the speed check found (2026-12-16).** Opensky measures 0.9 to 1.6 s from the end of speech to the first action with Gemini Live (real API calls), and a 3.47 s median per action with GPT-6.3 Astra on a real desktop. Freefall shows about 0.9 s to the first action once warm, but only with a stand-in model; its README says real-model results are still being measured. With a single action at about a second, the slow part of a CRM lookup becomes the CRM's own page loads. Estimate: 5 to 10 s for search, results and record, before replay.

## 3. Onboarding (I-14)

Three steps, in this order, each on one screen. No macOS System Settings trips.

### 3.1 Sign in with an email code

- The broker enters their work email. Amor sends a **6-digit code** and the broker types it into Amor.
- **Not a magic link.** Brokers read email on their phone, and a link opened there cannot sign in a desktop app without deep-link handling. A code works wherever the email is read. A magic link can be added later as a second option.
- Code valid for 10 minutes, single use, 5 wrong attempts lock that code. "Send a new code" after 30 s.
- The session persists on the Mac (refresh token in the macOS Keychain) so the broker is not asked again on every launch.
- Replaces today's static API token (`apiToken` in [src/api/client.ts](../../../src/api/client.ts)) with a per-broker session.

**Acceptance**
- A new broker with no account reaches step 2 in under 60 s at the median.
- No password is created, stored or asked for anywhere.
- Quitting and reopening Amor does not ask for the code again until the session expires or the broker signs out.

### 3.2 Verify the phone number (Twilio)

- The broker enters their business number. Amor verifies it with **Twilio Verify** (already used by the Voicee backend): SMS code by default, with **"Call me with the code instead"** for desk and VoIP lines that can't receive SMS.
- **Verifying is not linking.** An SMS code proves the broker owns the number. It does not route calls through Amor. For launch, the goal of this step is that **Amor's outbound calls show the broker's own number** (caller ID). The Voicee backend team must confirm this is possible with the verified number (Twilio supports verified caller IDs for outbound calls). Number porting and call forwarding are out of scope for onboarding.
- US numbers only for launch. The input defaults to +1 (fixes the +55 default from I-13).

**Acceptance**
- SMS and voice-call codes both work on a US mobile and a US VoIP number.
- After verification, a test call from Amor shows the broker's number on the receiving phone.
- A broker who can't receive the code can skip and is told what won't work until they verify (outbound caller ID). Skipping never blocks the first call.

### 3.3 Allow the microphone

- One macOS prompt, for the microphone, so Amor can transcribe the broker's side of the call.
- **No Accessibility or Screen Recording during onboarding.** The CRM path (D-07) doesn't need them. They are asked later, just in time, only if the broker uses a feature that controls other Mac apps (Lessons, L-04).
- Before the prompt, one line says why: "Amor listens to your side of the call to write the transcript and fill your CRM."
- Call-recording consent is handled per call, not here (I-11: announce recording on every call).

**Acceptance**
- Onboarding shows exactly one macOS permission prompt.
- Denying the microphone explains how to turn it on and still lets the broker into Amor.

### 3.4 After onboarding

- Land on Home with one clear next action: **"Make your first call."**
- The CRM is **not** asked for here (D-06). It is asked at the end of the first call (4.2).

**Onboarding metric (proposed):** time from first launch to the first completed call, and the share of new brokers who place a call in their first session. Logged through the pilot event log (I-01).

## 4. CRM autofill on the live call (I-15)

### 4.1 Settings: connect the CRM

- **Settings → CRM:** the broker pastes their CRM's web address and presses **Sign in**. Amor opens it in its embedded browser and the broker signs in themselves, including any MFA. Amor never sees or stores the password.
- The signed-in session is kept in Amor's browser profile (partition per broker), so the CRM stays signed in between calls.
- Amor checks the connection: it can reach the CRM's search page while signed in. Status shows **Connected**, **Signed out** or **Not set up**.

### 4.2 Just-in-time prompt after the first call

When a call ends and no CRM is connected, Amor shows the fields it pulled from the call (name, phone, date of birth, address, vehicle or property, current carrier) and asks: **"Where do you keep clients? Paste your CRM link and I'll put this in."** This is the same setting as 4.1, asked at the moment the broker wants it. Dismissible; asked again after the next call at most once.

### 4.3 Teach the lookup once

The first time a CRM is connected, Amor learns how to **find a customer by phone number and open their record** in that CRM:

1. Navigator works it out with the model (search field, type number, open first matching result).
2. On success, Amor saves the steps as a **recorded workflow** keyed to the CRM's address: page structure targets (labels, roles, stable selectors), not screen positions.
3. Every later lookup **replays the workflow without a model**. The model only steps in when a step's target is missing, and a successful repair updates the workflow.

This is the Lessons idea (Pillar 3) applied to the CRM, and Opensky's saved workflows show the pattern.

### 4.4 During a call

| When | What Amor does | Model? | Needs the broker? |
|---|---|---|---|
| **Call starts ringing or dialling** (number known) | Starts the lookup in the background CRM tab. The record is usually open before the broker asks. | No (replay) | No |
| Broker says a **lookup phrase**: "let me find your record", "let me pull up your account" | Brings the CRM tab forward with the record open. If the lookup hasn't finished, shows progress. | No | No |
| Broker says an **update phrase**: "let me update your address", "what's your date of birth" | Watches the transcript for the value, then stages it for the matching field. | Yes, to pick the field and parse the value | Confirm before save |
| Call ends | Shows a summary of every staged change for one-click confirm, plus anything not yet written. | Yes | Confirm |

**Rules**
- **Read is automatic, write is confirmed.** Finding and opening records happens on its own. Typing into the CRM shows the value in the field and waits for the broker's confirm. The broker's click saves the record. Amor never presses the CRM's own Save, Submit or Delete (consistent with D-04 until E5 says otherwise).
- **Triggers come from the broker's words, not the customer's.** Amor uses the speaker-separated transcript and acts only on the broker's channel.
- **Numbers are read back.** Dates of birth, phone numbers, ZIP codes and VINs are shown in the confirm with the transcript snippet they came from, because speech-to-text confuses "fifteen" and "fifty".
- **Never invent a value** (I-04). If the transcript doesn't contain a field, it stays empty.
- **Signed out or MFA:** if the CRM tab lands on a login or MFA page, Amor stops, tells the broker "Your CRM signed you out", and brings the tab forward for them to sign in. The call is never affected.
- **The broker can stop it at any time** with one visible control, and every action is listed live (O4.4).

### 4.5 Speed budget

| Step | Target |
|---|---|
| Ring to record open (replay) | ≤ CRM page-load time + 1 s of Amor overhead; record open before the broker's lookup phrase on ≥ 80 % of calls |
| Lookup phrase to CRM tab in front | ≤ 300 ms |
| Update phrase to value staged in the field | ≤ 3 s median |
| Model repair of a broken replay step | ≤ 5 s, then hand to the broker |

Borrowed from Freefall: run each action as soon as the plan line is written; send yes/no questions ("is this the right customer?", "did the page finish?") to a fast decision model; keep a per-action timing log (feeds I-01 and O1.1).

### 4.6 Privacy and trust

- Only the CRM tab's content goes to the model, and only when replay needs a repair or a value needs mapping. Never the full screen.
- Social Security numbers, driver's license numbers and health details follow the existing redaction rules and are never logged in clear (O4.2).
- Each staged and saved change is logged with its transcript source (I-01).

## 5. Where the code starts

- **Embedded browser:** Amor already runs a browser in a `WebContentsView` ([electron/main.ts](../../../electron/main.ts), [src/components/BrowserHostSlot.tsx](../../../src/components/BrowserHostSlot.tsx)) with browser state persisted by the OpenBot runtime, and a Navigator loop with a 15-second budget ([src/agent/browserAutomationPremise.ts](../../../src/agent/browserAutomationPremise.ts)). I-15 adds a CRM tab with its own session partition, the recorded-workflow replay, and the trigger handling.
- **CRM panel:** [src/components/CrmGatherPanel.tsx](../../../src/components/CrmGatherPanel.tsx) today shows a simulated gather ([src/state/crmScrapeSimulation.ts](../../../src/state/crmScrapeSimulation.ts)). It becomes the live view of lookup and staged changes.
- **Mac permissions:** [electron/macPermissions.ts](../../../electron/macPermissions.ts) checks Screen Recording and Accessibility. Onboarding must stop asking for them, and ask only the microphone.
- **Phone numbers:** `normalizeE164` in [src/agent/voiceeShortcuts.ts](../../../src/agent/voiceeShortcuts.ts) defaults to +55 (I-13 fixes it).
- **Not in this repository:** the Voicee Go backend (Twilio, sessions, email codes). Email-code sign-in and Twilio verification are backend work there.

## 6. Out of scope for this release

- Magic links, passwords and single sign-on.
- Number porting and call forwarding.
- Desktop (non-web) CRMs and agency systems. Those go through L-04 if E1 finds them.
- CRM API integrations (L-02 stays conditional on E2).
- Amor pressing the CRM's Save or Submit.

## 7. Open questions

1. Can the Voicee backend place outbound calls with the broker's verified number as caller ID? (Backend team, before building 3.2.)
2. Which web CRMs do the first pilot brokers use? (I-02 shadowing; decides which CRM the first recorded lookup targets.)
3. Do US state insurance data-security rules require multi-factor sign-in for an app holding client data? If so, the email code plus a verified phone may need to be a two-factor sign-in. (I-11 review with counsel.)
4. Which email provider sends the codes, and from which domain? (Backend.)

## 8. Assumptions and how they are tested

| # | Assumption | Tested by |
|---|---|---|
| C13 | Web CRMs used by small US brokerages can be read and driven through the page structure in Amor's browser, and their sessions stay signed in long enough between calls. | E8 |
| C14 | Brokers say recognisable phrases ("let me find your record") that are reliable triggers. | E8, then the pilot |
| C15 | Brokers will connect their CRM when asked after their first call, without it being an onboarding step. | Pilot (I-03): share of brokers with a connected CRM by end of week 1 |

**E8** (in [EXPERIMENTS.md](../EXPERIMENTS.md)) times "find customer by phone and open the record" and "stage three fields" in the embedded browser against Opensky and Freefall streaming the screen, 20 runs each on one demo web CRM and the first pilot CRM. Threshold: the embedded browser's median is no slower than screen streaming, the record opens before the lookup phrase on at least 80 % of calls when started on ring, and zero values land in the wrong field. If screen streaming is more than 30 % faster at the median, or the embedded browser cannot drive a pilot CRM, D-07 is revisited and CRM work moves onto L-04.

## 9. Build order

**First goal (G1, set 2026-12-17):** call a customer and find them in the CRM. It pulls the read path forward, ahead of onboarding: a test CRM (I-18), then the lookup when the call connects, model-driven at first (I-20, the read part of 4.3 and 4.4), then 4.1 Settings (I-19). The order below is unchanged after that.

1. I-13 phone defaults (+1), then **3.1 email code** and **3.2 phone verification** (backend first, then the onboarding screens). **3.3 microphone only.**
2. **4.1 Settings → CRM** with sign-in in the embedded browser and connection status.
3. **E8** on a demo web CRM: model-driven lookup, then recorded replay, timed against Opensky/Freefall.
4. **4.3 recorded lookup**, **4.4 lookup on ring and lookup phrase** (read path only).
5. **4.4 update phrases with confirm** (write path), **4.2 just-in-time prompt**, and the end-of-call summary.
6. Re-run E8 on the first pilot broker's CRM before the concierge pilot (I-03).
