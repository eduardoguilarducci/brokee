# Amor — Initiatives

Status: draft for review · December 2026

This document proposes initiatives that could deliver the outcomes in [OUTCOMES.md](./OUTCOMES.md). For each one it names the outcomes it moves, what already exists in the repository, the alternatives considered, its dependencies and the cheapest experiment that would tell us whether to invest further. It also challenges several assumptions that the current code and plans take for granted.

## How to read this

- **Outcome IDs** (O1.1 … O5.5) come from OUTCOMES.md. Problem (P1 to P7) and assumption (A1 to A4) IDs come from [VISION.md](./VISION.md).
- **Effort** is a rough size for one builder: **S** is days, **M** is one to three weeks, **L** is more.
- **Evidence.** The repository holds no customer evidence. Every initiative is a bet, and each one names the experiment that would test it before it gets built out. Claims about the code below are from reading the tree; claims about brokers are hypotheses.
- There is no issue tracker in use (GitHub has no open issues). The "backlog" here is what the docs and code leave unfinished: the decisions listed in STRATEGY.md, the instrumentation in OUTCOMES.md, the Lessons slices still to come in [docs/lessons.md](./docs/lessons.md), the open threads in [docs/companion-performance-design.md](./docs/companion-performance-design.md), and the demo and simulated data paths in `src/`.

---

## What the repository already gives us

Reading the code turned up four things the strategy documents do not mention, and they change what the initiatives should be.

1. **The backend already keeps a call journal.** The client calls `GET /api/v1/calls/history`, `/calls/{id}/transcript`, `/calls/{id}/metrics` and `/calls/{id}/events` ([src/api/client.ts](./src/api/client.ts)). OUTCOMES.md says "none of these events are logged today". Call start, end and transcript timing likely exist already in the Voicee Go backend; what is missing is the Amor-side events (profile source, quote read-back, action-item edits, replay outcome) and a place that joins them.
2. **The backend already has a post-call insights path.** The session hook polls `/calls/{id}/insights` and handles an `insights.ready` event ([src/hooks/useCompanionSession.ts](./src/hooks/useCompanionSession.ts)). The companion labels every `insights.ready` result as simulated and keeps a simulated snapshot over a later backend one, so it is unclear from this repository whether the Go backend produces real summaries. If it does, real post-call notes are a wiring change, not a new feature. Checking the Go tree settles it.
3. **The demo intake invents a date of birth.** `defaultBrokerDob` derives a birth date from a hash of the customer's name ([src/state/brokerForm.ts](./src/state/brokerForm.ts)), and the CRM simulation sends it to the Navigator form ([src/state/crmScrapeSimulation.ts](./src/state/crmScrapeSimulation.ts)). That is harmless in a demo but contradicts O1.4 ("zero invented values") and the Navigator's own rule "never invent". It must not survive into a pilot.
4. **The performance refactor is mostly done; its proof is not.** HotUI, Domain and Chrome stores exist (`src/hotui/`, `src/domain/`, `src/chrome/`), with one shared gaze sampler. The open thread is the measurement plan, which is also what O1.5 needs.

---

## Assumptions worth challenging

Each of these is built into the current code or plan. None is proven wrong; each deserves a cheap test before more is built on it.

| # | Assumption in the current plan | Challenge | Test |
|---|---|---|---|
| C1 | Amor must be the phone. Calls go through Amor's own SIP line via Voicee. | Brokers may run their customer conversations on their own mobile number or messaging apps, and switching numbers is a large adoption cost. If so, Amor's value has to reach calls it does not place. | Ask in every interview: "Which channel did your last 20 customer conversations happen on?" (E1) |
| C2 | Navigator has to be fast enough to quote during the call. | The value of quoting on the call (P3) is untested. A quote ready two minutes after hang-up, sent by message, may convert just as well and remove the 15-second constraint. | Concierge pilot comparing on-call and sent-after quotes (E3) |
| C3 | Automation is the product. | For the first pilot, a person can do the Navigator and follow-up work behind Amor's interface. That tests whether brokers want the outcome before we pay for reliable automation on each carrier site. | Concierge pilot (E3) |
| C4 | Customer context needs a CRM integration. | Many small brokers may keep customers in spreadsheets or carrier portals. A CSV import, or Navigator reading the broker's existing system in the browser, may beat an API integration. | Ask what they use; try a CSV import with one broker (E2) |
| C5 | Brokers will teach Lessons by demonstration. | Brokers may not have the time or patience to demonstrate tasks. The first skills could come from Navigator runs that already succeeded, or be recorded by the team during onboarding. | Count how many brokers record a lesson unprompted versus accept one recorded for them (E6) |
| C6 | Navigator should submit the form. | Stopping at the final review screen, with the broker clicking Submit, may raise trust (O4.3) at a small cost in speed (O1.1), and removes the risk of a wrong submission to a carrier. | A/B the two modes within the pilot (E5) |
| C7 | We need analytics before the pilot. | A local, append-only event log extending the backend journal is enough for 3 to 5 brokers. A third-party analytics product would also conflict with Pillar 4. | Build the minimal log (I-01) and check it answers every OUTCOMES.md metric |
| C8 | The broker uses a Mac (A3). | Lessons and desktop control are macOS-only. If brokers in the first market mostly use Windows, Pillar 3 is blocked for them, but Navigator (browser-only) is not. | Hardware question in interviews (E1) |

---

## Initiatives

Grouped by pillar. Each initiative lists the outcomes it moves.

### Pillar 5 — Prove it with real brokers (do first)

#### I-01 · Pilot event log

- **Outcomes:** enables measurement of O1.1–O1.5, O2.1, O2.3, O2.5, O3.1–O3.3, O4.1, O5.3.
- **What:** Extend the existing backend call journal with Amor events: profile source and load time, quote requested and read back, on-call or callback flag, call-end reason, action items kept, edited or deleted, lesson capture, approval and replay outcome, renderer long tasks over 250 ms. One weekly export per broker.
- **Exists today:** call history, transcript, metrics and events endpoints; Domain store as a single place where state changes are committed.
- **Alternatives:** (a) a third-party product analytics SDK — rejected for the pilot because it sends broker activity to another party; (b) manual tally sheets — fine for shadowing, too lossy for a four-week pilot.
- **Dependencies:** Pillar 4 redaction rules; first-market data rules (D-01).
- **Effort:** M.

#### I-02 · Broker shadowing and interview kit

- **Outcomes:** O5.1, O5.2, O5.5; establishes baselines for O1.2, O1.3, O1.4, O2.2, O2.4, O3.4, O4.5.
- **What:** A one-page observation sheet and interview guide covering every "unknown baseline" in OUTCOMES.md, plus the challenge questions in C1, C4, C5 and C8. A shared folder for notes, and an update to VISION.md's register after each round.
- **Alternatives:** a survey instead of shadowing — faster, but self-reported minutes per quote are unreliable, and P1 is about observed time.
- **Dependencies:** D-01 (market).
- **Effort:** S to prepare; the sessions themselves take two to four weeks.

#### I-03 · Concierge pilot

- **Outcomes:** O5.3, O5.4; first real readings for O1.2, O2.3, O2.4.
- **What:** Give 3 to 5 brokers Amor with real customer data, and have a person on the team do whatever the automation cannot yet do reliably: fill the carrier form, correct the post-call notes, enter follow-ups. The broker sees the same interface either way. Charge a small fee from week one to test O5.4 early.
- **Why:** It tests demand and willingness to pay before the hardest engineering (reliable carrier-site automation) is done, and it tells us which carrier sites and routines to automate first.
- **Alternatives:** (a) wait until Navigator is reliable on real sites — slower, and risks building for sites that do not matter; (b) a free pilot — easier to recruit, but O5.4 stays unknown.
- **Dependencies:** I-01, I-04, D-01, D-02; consent and data rules checked (I-11).
- **Effort:** M to set up; ongoing team time during the pilot.

### Pillar 1 — Win the live call

#### I-04 · Remove invented values from intake

- **Outcomes:** O1.4, O4.3.
- **What:** Delete `defaultBrokerDob` from the intake path. A field the call did not supply stays empty, and the broker is told what is missing. Add a test that fails if any intake field is not traced to call context or customer data.
- **Effort:** S.

#### I-05 · First real carrier site, with a recorded success rate

- **Outcomes:** O1.1, O1.2, O1.3, O1.4.
- **What:** Replace `DEMO_INTAKE_URL` with a per-broker list of target sites, starting with the one site pilot brokers quote on most. Record each run's time, outcome and field errors through I-01.
- **Alternatives:**
  - *Multi-carrier fan-out.* Fill the same details into two or three sites in parallel tabs and present the comparison. Higher value per call if A4 holds (brokers quote on several sites), but multiplies the failure surface. Do it second.
  - *Site-specific skills.* Record a Lesson per carrier site and replay it, rather than having the model work the page out each time. Faster and more predictable on sites that rarely change; more upkeep when they do. Worth testing against the generic Navigator on the first site (E4).
  - *Carrier or comparison APIs.* If any first-market carrier or quoting aggregator offers an API to brokers, it beats browser automation on speed and reliability. A4 assumes none exist; check during the competitive review (I-12).
- **Dependencies:** D-01, D-02, I-01, I-04.
- **Effort:** M per site, falling with each one.

#### I-06 · Prove the app stays responsive during calls

- **Outcomes:** O1.5.
- **What:** Finish the measurement plan left open in the performance design: renderer long-task logging into I-01, plus a before/after reading for each remaining strangler step.
- **Effort:** S.

### Pillar 2 — Know the customer, close the loop

#### I-07 · Real customer context, the cheapest way

- **Outcomes:** O2.1, O2.2, O2.5.
- **What:** Replace `DEMO_RECENT_CONTACTS`, the CRM fixtures and `DEV_DEMO_PRIORITIES` with one real source per broker. Start with the simplest path that works for the first brokers.
- **Alternatives, cheapest first:**
  1. *Spreadsheet or CSV import* of customers, policies and renewal dates. Hours to build; covers brokers without a CRM.
  2. *Navigator reads the broker's existing system* in the browser at call start (the staged "CRM scrape" in `crmScrapeSimulation.ts` is already shaped for this). No integration contract, but slower and more fragile.
  3. *API integration with one CRM.* Most reliable, highest cost; only once interviews show a common CRM.
- **Dependencies:** D-03 (data source), I-02 (to learn what brokers use).
- **Effort:** S for CSV; M for the others.

#### I-08 · Real post-call notes and follow-ups

- **Outcomes:** O2.3, O2.4, O2.5.
- **What:** Confirm whether the backend's insights are real; if so, prefer them over the simulated snapshot and stop labelling them simulated; if not, generate them from the final transcript. Then log keep, edit and delete on each action item (I-01), and feed due follow-ups and renewals into Home's daily priorities.
- **Alternative:** Send the follow-up to the customer for the broker (a message with the quote and next step), not only a reminder to the broker. Closes the loop in one step; needs C1's answer on which channel customers use.
- **Dependencies:** I-07 for renewals; I-01.
- **Effort:** S to M.

### Pillar 3 — Teach once, automate forever

#### I-09 · Close the Lessons loop with review and approval

- **Outcomes:** O3.1, O3.2, O3.3.
- **What:** Build the Learn and approval slices still to come in docs/lessons.md, and record each replay's outcome.
- **Alternatives:** (a) *Lessons from successful Navigator runs*: when the Navigator finishes a carrier form, offer to save that run as a skill, so brokers get skills without demonstrating anything; (b) *team-recorded starter skills* during onboarding for the routines named in interviews.
- **Dependencies:** I-02 (which routines matter), I-01, A3 answered.
- **Effort:** M to L.

#### I-10 · Measure repetitive work before automating it

- **Outcomes:** O3.4.
- **What:** Ask each pilot broker to list and time their three most repetitive weekly tasks before the pilot (part of I-02) and again in week 4. Choose the first skills from that list.
- **Effort:** S.

### Pillar 4 — Trust by design

#### I-11 · Trust checks before the pilot

- **Outcomes:** O4.1, O4.2, O4.4, O4.5.
- **What:** (a) An automated scan of stored captures, lesson traces and logs for passwords, payment numbers and government IDs, run each release; (b) call-end reason logged (I-01) so "the AI never drops a call" is measured, not only asserted; (c) a review of first-market rules on call recording and personal data (for Brazil, this would include the LGPD — to be confirmed once D-01 is made); (d) a five-minute task test at onboarding: "show me what the agent is doing and stop it".
- **Dependencies:** D-01.
- **Effort:** S to M.

#### I-12 · Competitive and channel review

- **Outcomes:** O4.5, O5.5; informs C1, C4 and I-05's API alternative.
- **What:** Desk research on the tools brokers in the first market already use for quoting, CRM and customer messaging, and whether any carrier or comparison service offers an API to brokers.
- **Effort:** S.

---

## Experiments

Run these before or inside the pilot. Each has a threshold that decides what happens next.

| ID | Question | Method | Decides | Threshold | Cost |
|---|---|---|---|---|---|
| E1 | Where do broker conversations happen, and on what hardware? | Interview question in every I-02 session (C1, C8) | Whether Amor must reach calls it does not place; whether Lessons can stay macOS-only | If under half of customer conversations are phone calls, re-scope Pillar 1 around messages before building more telephony | None beyond I-02 |
| E2 | Is a spreadsheet import enough customer context? | CSV import with one or two brokers for a week (I-07 option 1) | Whether to build a CRM integration at all | Profile populated on ≥ 80 % of calls to existing customers (O2.1) | Days |
| E3 | Does quoting during the call matter, and will brokers pay? | Concierge pilot (I-03). For half the quote requests, return the quote on the call; for the other half, send it within 10 minutes after | Whether the 15-second live constraint is worth its cost; first reading of O5.4 | On-call quotes convert at least 10 points better, or brokers strongly prefer them; ≥ 2 of 5 brokers pay | Team time over 4 weeks |
| E4 | Generic Navigator or recorded skill per carrier site? | Run both on the first real site for the same 20 quotes | How I-05 scales to more sites | Pick the one with the better p90 time and fewer field errors | Days |
| E5 | Should Navigator submit, or stop at review? | Alternate the two modes per broker week in the pilot | The open decision in STRATEGY.md | Keep auto-submit only if O4.3 stays ≥ 80 % and field errors are zero | None beyond the pilot |
| E6 | Will brokers teach Amor themselves? | Offer Lessons to pilot brokers, and also offer to record a routine for them | Whether to invest in I-09 (a) and (b) or in self-service capture | If fewer than half record a lesson unprompted by week 3, lead with team-recorded and Navigator-derived skills | None beyond the pilot |

---

## Dependencies and sequence

```
Decisions D-01 market ─┬─> I-02 shadowing/interviews ─┬─> I-07 customer context ─> I-08 post-call loop
                       │                              ├─> I-10 repetitive-task baseline ─> I-09 Lessons loop
                       │                              └─> D-02 first carrier sites ─> I-05 real carrier site
                       ├─> I-11 trust checks
                       └─> I-12 competitive review
I-04 no invented values ─┐
I-01 pilot event log ────┼─> I-03 concierge pilot (E3, E5, E6 run inside it)
I-06 responsiveness ─────┘
```

**Now (next 2 to 4 weeks).** D-01, I-04, I-06, I-01, I-02, I-12. Small, mostly independent, and each either removes a pilot risk or establishes a baseline.

**Next (pilot setup and first 4 weeks).** I-07 via CSV, I-08, I-11, I-05 on one site, I-03 with E3, E5 and E6.

**Later (after the pilot readout).** Multi-carrier fan-out, a CRM integration if E2 fails, I-09 at full scope if E6 supports it, and any re-scope of Pillar 1 that E1 calls for.

## Decisions this depends on

These are the decisions already listed in STRATEGY.md, restated with what each one unblocks.

| ID | Decision | Unblocks |
|---|---|---|
| D-01 | Confirm the first market (Brazil is an inference from the code) | I-01 data rules, I-02, I-11, I-12 |
| D-02 | Name the first carrier or comparison sites | I-05, E4 |
| D-03 | Choose the first customer data source | I-07, E2 |
| D-04 | Navigator submits or stops at review | Settled by E5 rather than decided up front |
| D-05 | Concierge pilot, paid or free | I-03, O5.4 |

## What this document deliberately does not propose

- More integrations before the first real one works.
- Windows support before E1 answers the hardware question.
- Further performance refactoring without measurements from I-06.
- Any initiative that sends call content or broker activity to a third party for analytics.
