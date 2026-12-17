# Amor — Roadmap

Status: draft for review · December 2026

This is Amor's outcome-driven roadmap. It takes the vision in [VISION.md](./VISION.md), the five pillars in [STRATEGY.md](./STRATEGY.md) and the measurable outcomes in [OUTCOMES.md](./OUTCOMES.md), and orders the initiatives that deliver them into **Now**, **Next** and **Later**. The experiments that test each bet are in [EXPERIMENTS.md](./EXPERIMENTS.md).

**First market (decided December 2026):** the United States, small and medium brokerages working auto, home and health insurance.

The same roadmap is in machine-readable form in [roadmap/roadmap.json](./roadmap/roadmap.json), which is the canonical source. [roadmap/index.html](./roadmap/index.html) is the interactive board generated from it: open the file directly in any browser.

## How to read this

- **Each horizon has an outcome goal.** Items are there because they move a named outcome (O1.1 … O5.5 from OUTCOMES.md), not because they are features on a list. A horizon is done when its exit criteria are met, not when its items ship.
- **Horizons are sequences, not dates.** Now is roughly the next 2 to 4 weeks. Next is pilot setup plus a four-week pilot, about 6 to 8 weeks. Later starts after the pilot readout.
- **Pillar and area.** The pillar (P1 … P5, from STRATEGY.md) says *why* an item is built. The product area (Account & Setup, Communications, Navigator, Brain, Trust, or Discovery & pilot for work that is not part of the app) says *where it lives* in the app. Every item has exactly one of each. Areas are defined in [PRODUCT_AREAS.md](./PRODUCT_AREAS.md).
- **Effort** is a rough size for one builder: **S** is days, **M** is one to three weeks, **L** is more.
- **Evidence.** The repository holds no customer evidence: no interviews, analytics or pilot results. Every score below is a judgement from the product documents, and confidence is deliberately low wherever an item rests on an untested assumption. The Now horizon exists to replace these judgements with observations.

## How items are prioritized

Each item is scored from 1 (low) to 5 (high) on five criteria, and the weighted sum is its priority score.

| Criterion | Weight | What a 5 means |
|---|---|---|
| Impact | 30 % | Moves a horizon's target outcome directly, or unblocks several outcomes |
| Customer value | 25 % | A broker would notice and value it in their day |
| Strategic alignment | 20 % | Serves the pillar order in STRATEGY.md: Pillar 5 gates, Pillar 1 is the wedge, Pillar 4 is the floor |
| Confidence | 15 % | Evidence or code shows it will work and matter |
| Ease | 10 % | Small effort, few dependencies, fully in the team's control |

**Score orders items inside a horizon. Dependencies decide the horizon.** That is why the concierge pilot (I-03), the highest-scoring initiative, sits in Next: it cannot start until the event log, the intake fix and the trust checks are done.

---

## Roadmap at a glance

| | Now | Next | Later |
|---|---|---|---|
| **Outcome goal** | Know the baselines and make Amor safe to put in front of real brokers | Real brokers use Amor on real calls, and at least two of them pay | Scale what the pilot proved: more carrier sites, the follow-up loop, and taught routines |
| **Target outcomes** | O5.1, O5.2, O5.5, O1.4, O1.5 | O5.3, O5.4, O1.1, O1.2, O2.1, O2.3, O4.1 to O4.4 | O1.1, O1.3, O2.4, O2.5, O3.1 to O3.4 |
| **Items, by score** | I-20 (4.50, first goal), I-02 (4.35), I-13 (4.15), I-19 (4.00, first goal), I-21 (4.20, after the first goal), I-04 (3.95), I-01 (3.60), I-18 (3.45, first goal), I-12 (3.30), I-06 (2.95). D-01 decided: US | I-03 (4.40), I-16 (4.40), I-05 (4.25), I-15 (4.05), I-14 (3.90), I-11 (3.85), I-07 (3.85), I-17 (3.60), I-08 (3.45), I-10 (2.80). D-06, D-07 decided | L-01 (3.75), L-04 (3.65), L-03 (3.10), L-02 (2.90, conditional), I-09 (2.85), L-05 (2.75) |
| **Experiments** | E1 | E2, E3, E4, E5, E6, E8 | E7, and re-run earlier ones on new sites as needed |

## Status at a glance (synced with main at f123af2, 2026-12-17)

| Status | Items |
|---|---|
| Done | D-01, D-06, D-07, I-18 (BayDesk demo CRM), I-19 (Settings → CRM), I-20 (find the caller), I-21 (register a new caller) |
| In progress | I-13 (+1 default done; Brazilian demo fixtures and US intake fields left), I-04 (CRM path invents nothing; demo intake still invents a date of birth), I-15 (lookup replay and new-contact write exist; trigger phrases and confirmed updates left; navigation engine behind `AMOR_NAV_ENGINE`), I-16 (call-end and silence warnings; far-side audio blocked on the desk setup) |
| Not started | I-01, I-02, I-03, I-05, I-06, I-07, I-08, I-10, I-11, I-12, I-14, I-17, and all Later items |

The board shows the same in each item's "Where it is today".

## Product areas and the first 10 brokers

Decided 2026-12-17 (details in [PRODUCT_AREAS.md](./PRODUCT_AREAS.md)). Amor's app is organized as one foundation, three pillars and one cross-cutting area, built in the order data flows on a call:

**Account & Setup** (foundation) → **Communications** → **Navigator** → **Brain**, with **Trust** built alongside all of them.

For the first 10 US brokers, the focus is **Communications done really well**, a **thin slice of Navigator** (the CRM autofill moment, I-15) and the **Brain as plain customer memory** (I-07, I-08). Communications' pilot bar is: calls never fail, the transcript is accurate on the details Amor acts on, and everything the customer sends lands on their record. I-16 and I-17 were added for that bar; L-05 gives the Brain's later layers (agency playbook, broker style) a place on the roadmap.

| Area | Now | Next | Later |
|---|---|---|---|
| Account & Setup | I-19 | I-14 | — |
| Communications | I-13, I-06 | I-16, I-17 | L-03 |
| Navigator | I-20, I-21, I-18, I-04 | I-05, D-06, D-07, I-15 | L-01, L-04 |
| Brain | — | I-07, I-08 | L-02, I-09, L-05 |
| Trust | — | I-11 | — |
| Discovery & pilot | D-01, I-02, I-01, I-12 | I-03, I-10 | — |

Account & Setup and Trust have little on the board by design: Setup's only job is a first helped call in under 3 minutes, and Trust is a gate on every area rather than a feature.

---

## First goal (G1) — call a customer and find them in the CRM

Set by the founder on 2026-12-17: **open Amor, call a customer, see the call transcribed live, and Amor finds that customer in the CRM and opens their record.** It is the read half of the CRM autofill moment (I-15), and the first time Amor does something real in a broker's own system. The board's **First goal** view shows the same table.

**Done when:** on an internal call to a test customer's US number, the customer's CRM record is open in Amor's browser and their name is on the call screen, with nothing typed by the broker and no demo data.

**Not in this goal:** writing into the CRM (I-15), onboarding (I-14), the pilot bar for transcript accuracy (I-16), and recorded replay of the lookup (spec 4.3).

**Status (synced with main at f123af2, 2026-12-17):** built, not yet signed off. Every step exists; the done-when call has not been made because the caller's audio does not reach the desk Mac.

| Step | State today | Where it is | Item |
|---|---|---|---|
| 1. Open Amor | Works | The Electron app runs on the Mac (`npm run dev`). An internal test needs no sign-in. | — |
| 2. Call a US number | Works | Bare 10-digit numbers default to +1 (PR #15); call screen and dialer match the prototype (PR #27). The desk caller ID is a Brazilian mobile and test calls dial that same number, where the far side hangs up after 19 to 28 s (voicemail). | I-13 |
| 3. Transcribe the call live | Partly | The broker's side streams live. No audio from the far side reaches the Mac (0 received frames on every call, NAT), so the caller isn't transcribed; Amor warns after 6 s (PR #25). | **I-16** |
| 4. A CRM with the test customer in it | Works | BayDesk demo CRM (Miami customers, 305-555-01xx) is the default. 555 numbers can't ring: add a customer with a number you can dial for the sign-off call. | I-18 (done) |
| 5. Point Amor at the CRM, kept signed in | Works | Settings → CRM, own signed-in browser partition, Signed out / Sign in on the call screen (PR #15). | I-19 (done) |
| 6. Find the caller and open the record | Works | Search starts at Call press: phone first, then the name or email heard on the call, tolerant of misspellings and nicknames; CRM shown live in the Navigator (PRs #15, #17, #19 to #23, #26). About 0.4 s by phone, 1.5 s by name on BayDesk. | I-20 (done) |
| 7. Show the found customer on the call screen | Works | The call card shows the customer as the CRM has them; an unknown caller gets the new-client checklist (I-21). | I-20 (done) |

**Next for this goal: I-16's audio path.** Fix the far-side audio (port forward or symmetric RTP, or run the call hub on the server), add a BayDesk customer whose number you can dial, and make the done-when call.

---

## Now — Know the baselines and make Amor safe to pilot

**Timeframe.** Next 2 to 4 weeks.

**Why this goal.** Most targets in OUTCOMES.md are relative to baselines nobody has measured, and the demo intake still invents data. Until both are fixed, a pilot would produce numbers we cannot read and a risk we cannot accept.

**Exit criteria.** Amor works for US brokers (US numbers, English, US intake forms); at least 5 US brokers shadowed; baselines for O1.2, O1.3 and O2.2 recorded; no invented intake values; the pilot event log answers every OUTCOMES.md metric on internal calls.

| Rank | Item | Pillar | Area | Outcomes | Effort | Impact | Value | Align | Conf. | Ease | Score |
|---|---|---|---|---|---|---|---|---|---|---|---|
| — | ~~D-01 Confirm the first market~~ **Decided:** US, small and medium brokerages, auto, home and health | 5 | Discovery & pilot | O5.1, O5.2 | — | | | | | | done |
| 1 | I-02 Broker shadowing and interview kit | 5 | Discovery & pilot | O5.1, O5.2, O5.5 | S | 5 | 3 | 5 | 4 | 5 | **4.35** |
| 2 | I-13 Make Amor work for US brokers | 1 | Communications | O1.4, O5.3 | S–M | 4 | 4 | 4 | 5 | 4 | **4.15** |
| 3 | I-04 Remove invented values from intake | 1 | Navigator | O1.4, O4.3 | S | 3 | 4 | 4 | 5 | 5 | **3.95** |
| 4 | I-01 Pilot event log | 5 | Discovery & pilot | O1.1, O1.2, O1.5, O2.1, O2.3, O3.2, O4.1, O5.3 | M | 4 | 2 | 5 | 4 | 3 | **3.60** |
| 5 | I-12 Competitive and channel review | 5 | Discovery & pilot | O4.5, O5.5 | S | 3 | 2 | 4 | 4 | 5 | **3.30** |
| 6 | I-06 Prove the app stays responsive during calls | 1 | Communications | O1.5 | S | 2 | 3 | 3 | 4 | 4 | **2.95** |

**First goal items (G1),** added 2026-12-17 and built ahead of the ranking above because the founder set the goal:

| Order | Item | Pillar | Area | Outcomes | Effort | Impact | Value | Align | Conf. | Ease | Score |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | I-18 A test web CRM with US demo customers | 2 | Navigator | O2.1 | S | 3 | 2 | 4 | 5 | 5 | **3.45** |
| 2 | I-20 Find the caller in the CRM when the call starts | 2 | Navigator | O2.1, O1.1, O4.4 | M | 5 | 5 | 5 | 3 | 3 | **4.50** |
| 3 | I-19 Connect the CRM in Settings, signed in inside Amor | 2 | Account & Setup | O2.1, O4.2 | S–M | 4 | 4 | 4 | 4 | 4 | **4.00** |
| 4 | I-21 Register a new caller from the live call (added 2026-12-17, right after G1) | 2 | Navigator | O2.1, O1.3, O1.4, O4.4 | M | 4 | 5 | 5 | 3 | 3 | **4.20** |

**Experiment in this horizon:** E1 (where conversations happen, and on what hardware), run inside I-02.

## Next — Real brokers on real calls, and two who pay

**Timeframe.** Pilot setup plus a four-week pilot, about 6 to 8 weeks.

**Why this goal.** Pillar 5 gates investment in the other four. A small paid pilot tests demand, willingness to pay and the value of quoting on the call before the hardest engineering, reliable automation on many carrier sites, is paid for.

**Exit criteria.** 3 to 5 brokers active for four consecutive weeks; a pilot readout with the results of E2 to E6; a paid plan or letter of intent from at least 2 brokers, or a clear reason why not.

| Rank | Item | Pillar | Area | Outcomes | Effort | Impact | Value | Align | Conf. | Ease | Score |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | I-03 Concierge pilot | 5 | Discovery & pilot | O5.3, O5.4, O1.2, O2.3, O2.4 | M | 5 | 5 | 5 | 3 | 2 | **4.40** |
| 2 | I-16 Calls and transcripts good enough to act on | 1 | Communications | O4.1, O1.4, O1.5, O5.3 | M | 5 | 5 | 5 | 3 | 2 | **4.40** |
| 3 | I-05 First real carrier site, with a recorded success rate | 1 | Navigator | O1.1 to O1.4 | M | 5 | 5 | 5 | 2 | 2 | **4.25** |
| 4 | I-15 CRM autofill on the live call, in Amor's browser | 2 | Navigator | O2.1, O1.3, O1.4, O4.4 | M–L | 5 | 5 | 4 | 2 | 2 | **4.05** |
| 5 | I-14 Easy onboarding: email code, verified phone, microphone | 5 | Account & Setup | O5.3, O4.5 | M | 4 | 4 | 4 | 4 | 3 | **3.90** |
| — | ~~D-06 CRM is web-based, set in Settings~~ **Decided** | 2 | Navigator | O2.1 | — | | | | | | done |
| — | ~~D-07 CRM work runs in Amor's embedded browser~~ **Decided**, revisit with E8 | 2 | Navigator | O1.1, O4.2 | — | | | | | | done |
| 6 | I-11 Trust checks before the pilot | 4 | Trust | O4.1, O4.2, O4.4, O4.5 | S–M | 4 | 3 | 5 | 4 | 3 | **3.85** |
| 7 | I-07 Real customer context via spreadsheet import | 2 | Brain | O2.1, O2.2, O2.5 | S | 4 | 4 | 4 | 3 | 4 | **3.85** |
| 8 | I-17 Customer messages and media land on the customer's record | 2 | Communications | O2.1, O2.3, O2.4 | M | 4 | 4 | 4 | 2 | 3 | **3.60** |
| 9 | I-08 Real post-call notes and follow-ups | 2 | Brain | O2.3, O2.4, O2.5 | S–M | 3 | 4 | 4 | 3 | 3 | **3.45** |
| 11 | I-10 Measure repetitive work before automating it | 3 | Discovery & pilot | O3.4 | S | 2 | 2 | 3 | 4 | 5 | **2.80** |

I-11 ranks sixth by score but is a gate: it must be finished before the first pilot call. I-10 ranks last but costs almost nothing and its baseline must be taken before the pilot starts.

I-14 and I-15 come from the December 2026 onboarding session: the moment Amor is built toward is *a broker calls a customer, sees the transcript live, and the customer's details appear in their CRM without being typed*. Onboarding (I-14) gets a new broker to that first call with three steps and no macOS System Settings trips; I-15 makes the CRM part real. The founder locked the direction and asked to revisit it once implementation shows how it performs: E8 is that checkpoint. Implementation detail is in [specs/onboarding-and-crm-autofill.md](./specs/onboarding-and-crm-autofill.md).

**Experiments in this horizon:** E2 (inside I-07), E3, E5 and E6 (inside I-03), E4 (inside I-05), E8 (inside I-15).

**Decisions due:** D-02 first carrier sites, D-03 first customer data source, D-05 paid or free pilot. D-04 (submit or stop at review) is settled by E5. D-06 and D-07 are decided (see below) and are revisited by E8.

## Later — Scale what the pilot proved

**Timeframe.** After the pilot readout. The order below is today's best guess; the readout re-scores every item.

| Rank | Item | Pillar | Area | Outcomes | Effort | Impact | Value | Align | Conf. | Ease | Score |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | L-01 Multi-carrier fan-out | 1 | Navigator | O1.1, O1.3 | M | 4 | 5 | 4 | 2 | 2 | **3.75** |
| 2 | L-04 Navigator on the broker's whole Mac, built on Freefall and Opensky | 1 | Navigator | O1.1, O1.3, O3.4, O4.4 | L | 4 | 5 | 4 | 2 | 1 | **3.65** |
| 3 | L-03 Send the follow-up to the customer | 2 | Communications | O2.4, O2.3 | M | 3 | 4 | 3 | 2 | 3 | **3.10** |
| 4 | L-02 CRM API integration (only if E2 fails) | 2 | Brain | O2.1, O2.4 | L | 3 | 4 | 3 | 2 | 1 | **2.90** |
| 5 | I-09 Close the Lessons loop with review and approval | 3 | Brain | O3.1, O3.2, O3.3 | M–L | 3 | 3 | 4 | 2 | 1 | **2.85** |
| 6 | L-05 Learn each broker's and agency's way of working | 3 | Brain | O3.1, O3.3, O4.3 | L | 3 | 4 | 3 | 1 | 1 | **2.75** |

**Experiment in this horizon:** E7 (Navigator on Freefall and Opensky acting on call intent), run inside L-04.

**Conditional re-scopes.** If E1 shows that under half of customer conversations are phone calls, Pillar 1 is re-scoped around messaging before more telephony is built. If E1 shows brokers mostly use Windows, Navigator work continues but Lessons (I-09) and Navigator on the whole Mac (L-04) wait.

---

## Initiatives in detail

### D-01 · First market — decided

**Decision (founder, December 2026): the United States, small and medium brokerages working auto, home and health insurance.** This replaces the earlier inference, from +55 numbers and Portuguese intents in the code, that Brazil came first. What it sets:

- **Interview pool (I-02):** owners, producers and account managers at small and medium US brokerages, sampled across all three lines.
- **Quoting sites (I-05, D-02):** US carrier portals and the comparative raters many independent agencies use for auto and home; health enrollment sites for health.
- **Data and legal rules (I-01, I-11):** US call-recording consent, insurance privacy and data-security rules, and health-data rules for the health line.
- **Product readiness (I-13):** the code still assumes Brazil and has to change before a US pilot.

**Unblocks:** I-01, I-02, I-11, I-12, I-13.

### D-06 · CRM is web-based, set in Settings — decided

**Decision (founder, 2026-12-16):** assume every broker's CRM is a web application. The broker connects it in **Settings → CRM** (paste the link, sign in inside Amor), not during onboarding. Amor also asks for it at the end of the broker's first call, when the value is on screen. **Revisit** if shadowing (I-02, E1) finds brokers on desktop-only agency systems; those would go through L-04.

### D-07 · CRM work runs in Amor's embedded browser — decided, revisit with E8

**Decision (founder, 2026-12-16):** CRM lookups and fills run in Amor's own embedded browser, driven through the page structure, with recorded lookups that replay without a model. Amor borrows Freefall's and Opensky's speed techniques (act while the plan is still being written, a fast model for yes-or-no checks, saved workflows, per-action timing) but not their screen streaming. Freefall and Opensky remain the base for work outside the CRM (L-04).

- **Why:** the model's time per decision is the same either way. Streaming the screen adds frame capture, pixel reading and synthetic input, and sends the whole screen to the model. The embedded browser reads the page directly, acts in milliseconds, sends only the CRM tab, and needs no macOS Accessibility or Screen Recording permission.
- **Revisit:** if E8 shows screen streaming more than 30 % faster at the median, or the embedded browser cannot drive a pilot broker's CRM, CRM work moves onto L-04.

### I-14 · Easy onboarding: email code, verified phone, microphone

- **What:** Three steps, one screen each, no trips to macOS System Settings: (1) sign in with a 6-digit code sent to the broker's email, no password and no magic link (a link opened on the phone can't sign in the Mac app); (2) verify the broker's business number with Twilio Verify, by SMS or a voice call for desk and VoIP lines, so Amor's outbound calls show the broker's own number; (3) allow the microphone. Accessibility and Screen Recording are asked later, only for features that control other Mac apps. Onboarding ends on Home with "Make your first call".
- **Why:** the first value is a helped call, not a finished setup. Every step before it costs brokers.
- **Measure:** time from first launch to first completed call, and the share of new brokers who call in their first session (through I-01).
- **Alternatives:** a magic link (fails when email is read on the phone); asking for the CRM and all Mac permissions up front (Screen Recording usually forces a restart, and the CRM path doesn't need it).
- **Depends on:** I-13 (US numbers), the Voicee backend (email codes, Twilio verification, verified caller ID), I-11 (recording consent per call, sign-in rules).
- **Spec:** [specs/onboarding-and-crm-autofill.md](./specs/onboarding-and-crm-autofill.md), section 3.

### I-18 · A test web CRM with US demo customers

- **What:** a real web CRM account used as a stand-in (a free tier is enough), loaded with 5 to 10 US test customers whose numbers the team can call.
- **Why:** there is no CRM to look anyone up in; today's "CRM" step is a Google Form filled with made-up customers. Replaced by the first pilot broker's CRM once I-02 names it.
- **Depends on:** nothing. No code.
- **Status: done.** The BayDesk demo CRM is the default address; three stand-in CRMs run in `npm run test:crm-e2e`. Its 555 numbers can't ring.

### I-20 · Find the caller in the CRM when the call starts

- **What:** the read path of I-15, built first. When a call connects, Navigator opens the CRM in Amor's embedded browser, searches the customer's phone number and opens their record; the call screen shows the customer as the CRM has them instead of the demo fixture. Version 1 lets the model work out the lookup each time; recorded replay (spec 4.3) comes once it works. Read only.
- **Why:** step 6 of the first goal and the step that does not exist yet. It replaces `crmScrapeSimulation` and the demo intake form on this path, and gives E8 its first real timings.
- **Outcomes:** O2.1, O1.1, O4.4.
- **Depends on:** I-18. E8 times it.
- **Status: done.** Search starts at Call press (on ring for incoming), phone first, then name or email from the transcript; the working lookup is saved per CRM and replayed. About 0.4 s by phone, 1.5 s by name on BayDesk.

### I-19 · Connect the CRM in Settings, signed in inside Amor

- **What:** spec 4.1, split out of I-15. The broker pastes the CRM's address in Settings and signs in inside Amor's browser; the session is kept in its own partition; Settings shows Connected, Signed out or Not set up.
- **Why:** the lookup is only repeatable once the CRM stays signed in between calls, and a broker has to be able to set it without a config file.
- **Depends on:** D-06, D-07.
- **Status: done** (PR #15).

### I-21 · Register a new caller from the live call

- **What:** when the caller isn't in the CRM, Amor searches again by the name heard on the call before treating them as new (a miss by phone may be a spouse's or work phone). Navigator then opens the CRM's own New contact form and reads which fields it requires; nothing is hard-coded per CRM. The call screen shows those fields as a silent checklist held in Amor that ticks off as the customer says each value, with "Still missing" telling the broker what to ask. The broker can fix any value; a field nobody mentions stays blank. Save stays disabled until the required fields are filled, and only the broker's Save makes Amor fill and submit the CRM's form.
- **Why:** "not in your CRM" was the dead end of the first goal, and it is the most common case for a small broker taking new leads. Decided in the brainstorm of 2026-12-17 (checklist during the call, the broker decides to save). Clickable prototype: [prototypes/g1-call-flow.html](./prototypes/g1-call-flow.html), outcome "New caller".
- **Outcomes:** O2.1, O1.3, O1.4 (nothing invented), O4.4 (the broker controls the only write).
- **Depends on:** I-20 (CRM view, page agent, name re-search), I-19.
- **Note on I-15:** this is the first write path and a narrow exception to "Amor never presses the CRM's Save": a new contact is created only after the broker presses Save in Amor.
- **Status: done** (PRs #18, #21, #24). The broker's model reads any CRM's New contact form from labels only, never values.

### I-15 · CRM autofill on the live call, in Amor's browser

Settings (I-19) and the read path (I-20) were split out on 2026-12-17 for the first goal; I-15 keeps lookup on ring by replay, trigger phrases and the confirmed write path.

- **What:** The broker connects their web CRM once (D-06). Amor learns how to find a customer by phone number in that CRM and saves it as a recorded workflow. When a call rings, Amor replays the lookup in a background tab, so the record is open before the broker says "let me find your record". The broker's own phrases trigger actions ("let me update your address"); Amor stages values from the transcript into the matching fields, shows numbers with the words they came from, and waits for the broker's confirm. Reading is automatic; writing is confirmed, and Amor never presses the CRM's own Save on its own (the one exception is I-21: a new client is created only after the broker presses Save in Amor). If the CRM signs the broker out, Amor hands the tab back instead of getting stuck.
- **Why:** it is the moment Amor is built toward, and it removes re-typing (P1) in the system brokers use most, not only in carrier sites.
- **Outcomes:** O2.1 (calls start with the real record), O1.3 (broker time saved), O1.4 (fields filled correctly, nothing invented), O4.4 (the broker sees and controls every action).
- **Alternatives:** Freefall or Opensky driving the CRM by streaming the screen (L-04; E8 compares them); a CRM API integration (L-02, still conditional on E2); a CSV import (I-07, which stays as the fallback for brokers without a web CRM).
- **Depends on:** I-19, I-20, D-06, D-07, I-04 (no invented values), I-13, I-11, I-01. E8 runs before the write path is built.
- **Spec:** [specs/onboarding-and-crm-autofill.md](./specs/onboarding-and-crm-autofill.md), section 4.
- **Status: in progress.** Lookup at Call press with recorded replay (I-20) and the new-contact write (I-21) exist. The adaptive navigation engine is in the code behind `AMOR_NAV_ENGINE`, off by default. Left: trigger phrases, confirmed updates to an existing record, E8.

### I-16 · Calls and transcripts good enough to act on

- **What:** Communications' pilot bar. Calls from the broker's own verified number never drop and have no delay the customer can hear. The live transcript gets right the details Amor acts on (names, dates of birth, addresses, VINs, policy numbers), and when it is unsure it says so instead of guessing.
- **Why:** decided 2026-12-17: Communications is what the first 10 brokers get done really well, and CRM autofill (I-15) is only as good as the transcript it reads. A wrong date of birth typed into a CRM costs more trust than a missing one.
- **Measure:** on every pilot call through I-01: dropped calls, audio delay, and the share of key details the broker had to correct.
- **Depends on:** I-13 (US numbers and English), I-14 (verified number), I-01. Must pass before the pilot's first real call.

### I-17 · Customer messages and media land on the customer's record

- **What:** SMS to and from the broker's number, and the photos and documents customers send (driver's license, declarations page, car photos), show up in Amor next to the calls, attached to the right customer.
- **Why:** part of Communications' pilot bar: nothing the customer says or sends gets lost.
- **Not yet:** WhatsApp, email and other channels wait for E1 to show which ones US customers use.
- **Depends on:** I-14, I-11 (texting follows TCPA rules). Confidence is low until E1 reports.

### I-01 · Pilot event log

- **What:** Extend the backend's existing call journal (`/calls/history`, `/calls/{id}/transcript`, `/metrics`, `/events` in [src/api/client.ts](../../src/api/client.ts)) with Amor events: profile source and load time, quote requested and read back, on-call or callback flag, call-end reason, action items kept, edited or deleted, lesson capture, approval and replay outcome, renderer long tasks over 250 ms. One weekly export per broker.
- **Alternatives:** a third-party analytics SDK, rejected because it sends broker activity to another party (Pillar 4); manual tally sheets, fine for shadowing but too lossy for a four-week pilot.
- **Depends on:** D-01, Pillar 4 redaction rules.

### I-02 · Broker shadowing and interview kit

- **What:** A one-page observation sheet and interview guide covering every unknown baseline in OUTCOMES.md, plus the challenge questions C1, C4, C5, C8, C9 and C10 in EXPERIMENTS.md. Recruit US brokers from small and medium agencies, with auto, home and health all represented, and record each broker's line mix and agency size. A shared folder for notes, and an update to VISION.md's assumptions register after each round.
- **Alternative:** a survey. Faster, but self-reported minutes per quote are unreliable, and P1 is about observed time.
- **Depends on:** D-01. Preparation takes days; the sessions take two to four weeks.

### I-03 · Concierge pilot

- **What:** 3 to 5 brokers use Amor with real customer data. A person on the team does whatever automation cannot yet do reliably (fill the carrier form, correct post-call notes, enter follow-ups). The broker sees the same interface either way. A small fee from week one tests O5.4 early.
- **Alternatives:** wait until Navigator is reliable on real sites (slower, and risks building for sites that do not matter); a free pilot (easier to recruit, but O5.4 stays unknown).
- **Depends on:** I-01, I-04, I-11, D-01, D-02, D-05.

### I-13 · Make Amor work for US brokers

- **What:** The code still assumes Brazil. Change it before any US pilot:
  - The dialer's number normalization turns any 10- or 11-digit number into +55 ([src/agent/voiceeShortcuts.ts](../../src/agent/voiceeShortcuts.ts)), so a US number typed without +1 would dial Brazil. Default to +1 for US numbers.
  - Phone placeholders, demo contacts and CRM fixtures use +55 numbers; replace them with US examples.
  - English-first intents and Navigator instructions ("Submit", not "Enviar"); US date, address and currency formats.
  - Intake fields for US auto (drivers, vehicles, VIN), home (property details) and health (household, income, plan), with driver's license numbers, Social Security numbers and health details treated as sensitive under the existing redaction rules.
- **Depends on:** D-01 (done).

### I-04 · Remove invented values from intake

- **What:** `defaultBrokerDob` derives a birth date from a hash of the customer's name ([src/state/brokerForm.ts](../../src/state/brokerForm.ts)), and the CRM simulation sends it to the Navigator form. Delete it from the intake path, leave missing fields empty and tell the broker what is missing, and add a test that fails if any intake field is not traced to call context or customer data.

### I-05 · First real carrier site, with a recorded success rate

- **What:** Replace `DEMO_INTAKE_URL` with a per-broker list of target sites, starting with the site pilot brokers quote on most. Record each run's time, outcome and field errors through I-01.
- **Alternatives:** multi-carrier fan-out (L-01, do it second); a recorded Lesson per carrier site instead of the generic Navigator (tested by E4); comparative raters, which many US independent agencies already use to quote auto and home across several carriers from one entry, so Navigator may fill the rater once and then the carrier portal to bind (C9, checked in shadowing and I-12); carrier or rater APIs, if I-12 finds any.
- **Depends on:** D-01, D-02, I-01, I-04. Effort is M per site, falling with each one.

### I-06 · Prove the app stays responsive during calls

- **What:** The performance refactor is mostly done (HotUI, Domain and Chrome stores exist); its proof is not. Add renderer long-task logging into I-01 and take a before/after reading for each remaining strangler step in [companion-performance-design.md](../companion-performance-design.md).

### I-07 · Real customer context via spreadsheet import

- **What:** Replace `DEMO_RECENT_CONTACTS`, the CRM fixtures and `DEV_DEMO_PRIORITIES` with one real source per broker, cheapest first: a CSV import of customers, policies and renewal dates; then Navigator reading the broker's existing system in the browser; then an API integration with one CRM (L-02) only if interviews show a common CRM and E2 fails.
- **Depends on:** I-02, D-03.

### I-08 · Real post-call notes and follow-ups

- **What:** The session hook already polls `/calls/{id}/insights` ([src/hooks/useCompanionSession.ts](../../src/hooks/useCompanionSession.ts)) but labels every result simulated. Confirm in the Go backend whether insights are real; if so, prefer them and drop the label; if not, generate them from the final transcript. Log keep, edit and delete on each action item, and feed due follow-ups and renewals into Home's daily priorities.
- **Depends on:** I-01, I-07.

### I-09 · Close the Lessons loop with review and approval

- **What:** Build the Learn and approval slices still to come in [lessons.md](../lessons.md), and record each replay's outcome.
- **Alternatives:** skills saved from successful Navigator runs; team-recorded starter skills during onboarding. E6 decides which leads.
- **Depends on:** I-02, I-10, I-01, and A3 (brokers use Macs) answered by E1.

### I-10 · Measure repetitive work before automating it

- **What:** Each pilot broker lists and times their three most repetitive weekly tasks before the pilot and again in week 4. The first skills come from that list.

### I-11 · Trust checks before the pilot

- **What:** An automated scan of stored captures, lesson traces and logs for passwords, payment numbers and government IDs each release; call-end reason logged so "the AI never drops a call" is measured; a review, with counsel, of the US rules that apply: call-recording consent (some states require every party's consent, so Amor should announce recording on every call), the privacy and data-security rules for insurance producers (GLBA and state insurance data-security laws), health-data rules for the health line, and outbound calling and texting rules before L-03 sends anything to customers; a five-minute onboarding test, "show me what the agent is doing and stop it".
- **Depends on:** D-01, I-01.

### I-12 · Competitive and channel review

- **What:** Desk research on the tools small and medium US brokerages already use: comparative raters for auto and home, agency management systems, health enrollment platforms, and customer messaging. Note which offer APIs or integrations to agencies. Informs C1, C4, C9 and I-05's alternatives.

### L-01 · Multi-carrier fan-out

Fill the same details into two or three carrier sites in parallel tabs and present the comparison. Higher value per call if brokers quote on several sites (A4), but it multiplies the failure surface. After I-05 works and E4 says how to scale.

### L-02 · CRM API integration (conditional)

Integrate with the one CRM interviews show is most common. Only if the spreadsheet import fails E2.

### L-04 · Navigator on the broker's whole Mac, built on Freefall and Opensky

- **What:** The same kind of feature as Sky, the Mac assistant OpenAI acquired in October 2025, which reads what is on screen and acts in the user's apps. Amor listens to the call, recognises the broker's intent as it happens ("let me get you a quote", "I'll update your address") and acts for the broker on their own Mac: fills the comparative rater, carrier portal and agency management system, researches quotes across sites, and looks up the customer, while the broker watches and can stop it at any moment. It reaches the apps and signed-in browser sessions the broker already uses, not only Amor's embedded browser.
- **Ambition:** This is where Navigator is headed: from one embedded browser to every app on the broker's Mac, driven by what is said on the call.
- **Not the CRM path, for now:** web CRM lookups and fills run in Amor's embedded browser (D-07, I-15). L-04 covers desktop apps and anything outside the CRM, and takes over the CRM only if E8 says so.
- **How:** Build on two open-source voice-and-screen agents for the Mac, both MIT-licensed, instead of writing the agent loop from scratch, and keep Amor's own desktop control ([electron/desktopControl.ts](../../electron/desktopControl.ts): accessibility tree first, screenshot when the tree is blind, synthetic input last) as the layer that touches the Mac.
  - [Opensky](https://github.com/saadkamal/opensky) is Electron and Node like Amor, so its modules can be ported into Amor's main process with no new runtime: local accessibility-tree pointing and clicking without a new screenshot, numbered controls the broker can pick by number, saved workflows that Lessons (I-09) can reuse, and local Whisper and Ollama paths for the data rules.
  - [Freefall](https://github.com/walidboulanouar/freefall) is a Python brain with a Swift macOS app. Amor would run its brain as a local sidecar and drive it through its MCP server (`freefall mcp`) or its WebSocket brain server: a planner that runs each command as it streams, a fast decision model for bounded questions (is this speech for me, is the step done, is this risky), a safety gate that asks before sending, deleting, paying or entering a password, and a per-action latency log in six clocks that feeds I-01 and O1.1.
  - Both started in December 2026 and move fast (Freefall about 50 commits, Opensky about 400, in their first two days; Freefall's Mac app is not yet signed). Amor pins a fork at a tested commit, tracks upstream deliberately, and keeps its own interfaces so either can be swapped out (C12). E7 decides the split.
- **Guardrails:** The broker approves which apps the agent may touch. Every action is shown live and logged through I-01 (O4.4). It never submits, binds, pays or signs without the broker's click (D-04). It never hangs up or mutes a call. Screenshots and call content go to no third party beyond the model provider the trust checks (I-11) approve, and Social Security numbers, driver's license numbers and health details stay under the existing redaction rules.
- **Outcomes:** O1.1 and O1.3 (quotes ready during the call, broker time saved), O3.4 (repetitive work goes away), O4.4 (brokers see and control what agents do).
- **Depends on:** I-05 (one quoting site works through Navigator), I-11, I-01, I-10, and A3 (brokers use Macs) answered by E1. Lessons (I-09) can later replay the same desktop skills.

### L-05 · Learn each broker's and agency's way of working

The Brain's two upper layers. **Agency playbook:** carrier preferences, underwriting rules and scripts the agency teaches once (builds on Lessons, I-09). **Broker style:** how this broker phrases things and handles follow-ups, so suggestions and drafted messages sound like them. Each layer has its own owner and privacy rule: the agency owns the playbook, the broker owns their style, and neither leaks between agencies. Waits for real call history from the pilot.

### L-03 · Send the follow-up to the customer

Amor sends the customer the quote and next step by message for the broker, instead of only reminding the broker. Closes the loop in one step; needs E1's answer on which channel customers use.

---

## Where the repository starts from

Reading the code turned up six facts that shape the items above:

1. **The backend already keeps a call journal** (history, transcript, metrics, events). Call timing likely exists in the Voicee Go backend; what is missing is the Amor-side events and a place that joins them. This makes I-01 an extension, not a new system.
2. **The backend already has a post-call insights path**, but the companion labels every result simulated. If the Go backend produces real summaries, I-08 is a wiring change.
3. **The demo intake invents a date of birth.** Harmless in a demo, but it contradicts O1.4 and Navigator's own "never invent" rule. I-04 removes it before any pilot.
4. **The performance refactor is mostly done; its proof is not.** I-06 adds the measurement.
5. **Amor already controls the Mac.** Lessons uses an Amor-native desktop control layer with Screen Recording and Accessibility permissions. L-04 adds intent detection during the call and an open-source agent loop on top; it does not start from zero.
6. **The code assumes Brazil.** The dialer turns a bare 10- or 11-digit number into +55, and demo data, intents and Navigator instructions are Brazilian. With the US decided as the first market, I-13 fixes this before any pilot.

## Dependencies and sequence

```
D-01 US ✓ ────┬─> I-02 shadowing ─────┬─> I-07 customer context ─> I-08 post-call ─> L-03 follow-up to customer
              │        (E1)           │        (E2)                                  L-02 CRM API (if E2 fails)
              │                       ├─> I-10 repetitive-task baseline ──────────> I-09 Lessons loop (E6)
              │                       └─> D-02 carrier sites ─> I-05 carrier site ─┬─> L-01 multi-carrier fan-out
              │                                                     (E4)          └─> L-04 Navigator on the whole Mac (E7)
              ├─> I-12 competitive review
              ├─> I-13 US-ready ──────┤
              ├─> I-11 trust checks ──┤
              └─> D-06 web CRM ✓, D-07 embedded browser ✓ ─> I-19 CRM in Settings ─┐
I-18 test CRM ─> I-20 find the caller in the CRM (first goal) ─────────────────────┴─> I-15 CRM autofill (E8) ─> I-03
I-13 US-ready ─> I-14 onboarding ─┬─> I-16 calls and transcripts ─────────────────────> I-03
                                  └─> I-17 messages and media
I-07 + I-08 customer memory ─> I-09 Lessons ─> L-05 broker and agency style
I-04 no invented values ──────────────┼─> I-03 concierge pilot (E3, E5, E6)
I-01 pilot event log ─────────────────┤
I-06 responsiveness ──────────────────┘
```

## Decisions this roadmap depends on

| ID | Decision | Due | Unblocks |
|---|---|---|---|
| D-01 | First market | **Decided December 2026:** US, small and medium brokerages, auto, home and health | I-01 data rules, I-02, I-11, I-12, I-13 |
| D-02 | Name the first carrier or comparison sites | Next, after shadowing | I-05, E4 |
| D-03 | Choose the first customer data source | Next, after shadowing | I-07, E2 |
| D-04 | Navigator submits or stops at review | Settled by E5 in the pilot | Trust (O4.3) vs speed (O1.1) |
| D-05 | Concierge pilot, paid or free | Next, before recruiting | I-03, O5.4 |
| D-06 | Where the CRM comes from | **Decided 2026-12-16:** every broker's CRM is web-based, connected in Settings, not in onboarding | I-15 |
| D-07 | Where CRM automation runs | **Decided 2026-12-16:** Amor's embedded browser, page structure plus recorded lookups. Revisited by E8 | I-15, E8 |

## How this roadmap changes

- **End of Now.** Re-score every item with the baselines and interview results. Confidence scores should rise or fall on evidence; if interviews rank follow-up loss (P5) above re-typing (P1), Pillar 2 items move ahead of Pillar 1 items, as STRATEGY.md says.
- **Pilot readout.** Each experiment's threshold in EXPERIMENTS.md says what moves. Later is re-planned from the readout.
- **Keep the files in step.** When an item, score or horizon changes here, change [roadmap/roadmap.json](./roadmap/roadmap.json) in the same commit, then run `npm run roadmap:build` to regenerate the board. `npm run roadmap:check` fails if the board is out of date.

## The interactive board

These rules hold for [roadmap/index.html](./roadmap/index.html):

- It is one self-contained HTML file with inline CSS, inline JavaScript and the roadmap data embedded.
- `roadmap.json` stays the canonical source. The board is generated from it by `scripts/build-roadmap.mjs` (template in `scripts/roadmap/template.html`) and is never edited by hand.
- It needs no server, external library or internet connection to render. The build fails if the page would load anything from outside the file.
- It uses the Warm Intelligence tokens, inlined at build time from `src/design-system/tokens.css` and `themes.css`, and supports light, dark and system themes.
- Each strategic pillar has its own colour. The pillar tiles at the top filter every view. Views: **Horizons** (Now, Next, Later), **Pillars × horizons** (shows where a pillar has nothing planned), **Product areas** (areas in build order, with what each covers, when it is done and the focus for the first 10 brokers), **Outcomes** (which items move each outcome, and which outcomes no item moves) and **Experiments & decisions**.
- Moving an item: drag its card to another horizon or cell, or open it and change horizon, pillar, product area or status. Moves stay in that browser until you press **Download roadmap.json**; replace the canonical file with it, update this document to match, and run `npm run roadmap:build`.

## What this roadmap deliberately does not include

- More integrations before the first real one works.
- Windows support before E1 answers the hardware question.
- Further performance refactoring without measurements from I-06.
- Anything that sends call content or broker activity to a third party for analytics.
