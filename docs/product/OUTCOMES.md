# Amor — Measurable Outcomes

Status: draft for review · December 2026

This document gives each pillar in [STRATEGY.md](./STRATEGY.md) three to five measurable customer or business outcomes. For each outcome it defines the metric, the baseline, a proposed target and how the result will be validated.

## How to read this

- **Baseline.** Marked **Known** only when the repository shows the value. Marked **⚠ Unknown** when no measurement exists, with the step that will establish it. As [VISION.md](./VISION.md) records, the repository holds no customer evidence, usage analytics or pilot results, so most baselines are unknown.
- **Proposed target.** A starting point for discussion, not a commitment. Targets marked *relative* depend on a baseline that does not exist yet and should be re-set once it does.
- **Measurement window.** Unless stated otherwise, targets apply to the supervised pilot described in Pillar 5: a handful of brokers on real calls in the first market (the United States: small and medium brokerages working auto, home and health), over at least four weeks.
- **IDs.** Outcome IDs (O1.1, O1.2 …) follow the pillar number. Problem (P1 to P7) and assumption (A1 to A4) IDs refer to VISION.md.

---

## Pillar 1 — Win the live call

| ID | Outcome | Metric | Baseline | Proposed target | Validation method |
|---|---|---|---|---|---|
| O1.1 | Quotes are ready while the customer is still talking | Median time from "customer details complete" to "quote number read back", on real carrier sites (p90 also reported) | ⚠ Unknown. Only a design target exists: ≤15 s from first tool call to confirmation on one demo Google Form ([browserAutomationPremise.ts](../../src/agent/browserAutomationPremise.ts)), never measured on a carrier site | Median ≤ 60 s, p90 ≤ 120 s per carrier site | Timestamp both events in the call log; review a sample of recordings to confirm when details were actually complete |
| O1.2 | Fewer quotes need a callback | Share of quote requests completed during the call rather than by callback | ⚠ Unknown. Establish in broker shadowing (Pillar 5) by counting callbacks per morning | ≥ 70 % of quote requests completed on the call; *relative*: at least +30 points over the shadowing baseline | Shadowing tally before the pilot; pilot call logs tag each quote as on-call or callback |
| O1.3 | Broker time saved per quote | Broker hands-on minutes per quote (typing, switching tabs, reading back) | ⚠ Unknown. Establish in shadowing: minutes and forms per quote (the A4/P1 test in VISION.md) | *Relative*: ≥ 50 % less than the manual baseline | Side-by-side timing of the same quote types, manual vs Amor, during shadowing and pilot |
| O1.4 | Forms are filled correctly | Field errors per submitted form (wrong, missing or invented values) | ⚠ Unknown for manual entry. Amor on real forms: not measured | ≤ the broker's own manual error rate, and zero invented IDs | Broker review of each submitted form in the pilot; audit a sample against the call transcript |
| O1.5 | The app never stalls during a call | Share of calls with a visible UI stall (input or render blocked > 250 ms) | ⚠ Unknown. The only signal is the builder's report that the app is slow in daily use ([companion-performance-design.md](../companion-performance-design.md)) | ≤ 1 % of calls | Add renderer long-task logging; confirm with broker reports in the pilot |

## Pillar 2 — Know the customer, close the loop

| ID | Outcome | Metric | Baseline | Proposed target | Validation method |
|---|---|---|---|---|---|
| O2.1 | Brokers start the call prepared | Share of calls where the customer profile is populated from a real data source before the call connects | Known: 0 %. Profiles use demo data ([client.ts](../../src/api/client.ts), [recentContacts.ts](../../src/state/recentContacts.ts)) | ≥ 80 % of calls to existing customers | Log profile source (real or demo) and load time at call connect |
| O2.2 | Less time spent preparing for calls | Broker minutes spent looking up a customer before or at the start of a call | ⚠ Unknown. Establish in shadowing | *Relative*: ≥ 50 % less than the shadowing baseline | Shadowing observation, repeated during the pilot |
| O2.3 | Post-call notes are trustworthy | Share of generated action items the broker keeps without editing | Known: not applicable yet. Post-call insights are simulated ([PostCallWorkspace.tsx](../../src/workspaces/PostCallWorkspace.tsx)) | ≥ 70 % kept unedited; ≥ 90 % kept with light edits | Log keep, edit and delete actions on each action item |
| O2.4 | Follow-ups happen on time | Share of renewals and pending proposals followed up by their due date | ⚠ Unknown. Establish from the broker's current CRM or spreadsheet history | *Relative*: +20 points over baseline; ≥ 90 % of renewals contacted before due date | Compare due dates with logged follow-up calls or tasks, before and during the pilot |
| O2.5 | Amor becomes the place the day starts | Share of pilot workdays the broker opens Home's daily priorities before the first call | Known: not applicable yet. Daily priorities are not connected to a data source ([DailyPriorities.tsx](../../src/components/home/DailyPriorities.tsx)) | ≥ 4 of 5 workdays per broker | App usage log (Home opened, first call time) |

## Pillar 3 — Teach once, automate forever

| ID | Outcome | Metric | Baseline | Proposed target | Validation method |
|---|---|---|---|---|---|
| O3.1 | A demonstration becomes a working skill | Share of lesson demonstrations that become an approved skill on the first try | Known: not measurable yet. Learn and skill approval are not built ([lessons.md](../lessons.md)) | ≥ 60 % first-try approval | Log each demonstration's path: captured, learned, approved, rejected or retried |
| O3.2 | Skills run reliably | Share of skill replays that finish without broker intervention | ⚠ Unknown. Replay exists but no success rate is recorded | ≥ 90 % of replays | Log replay outcome (completed, stopped by broker, failed) per run |
| O3.3 | Skills are used, not just created | Approved skills replayed at least once a week, per broker | Known: 0. No approved skills exist yet | ≥ 3 skills per broker in active weekly use by pilot week 4 | Replay log grouped by skill and week |
| O3.4 | Repetitive work goes away | Broker hours per week spent on routines that have a skill | ⚠ Unknown. Establish by asking brokers to list and time their three most repetitive weekly tasks (VISION.md P6 test) | ≥ 2 hours saved per broker per week | Pre-pilot self-reported time log, repeated in pilot week 4; cross-check with replay counts × task duration |

## Pillar 4 — Trust by design

| ID | Outcome | Metric | Baseline | Proposed target | Validation method |
|---|---|---|---|---|---|
| O4.1 | The AI never drops a call | Calls ended by anything other than an explicit hangup (agent cancel, navigation, crash) | Known as a rule, not a measurement: "cancelling an agent turn must not hang up a call" ([AGENTS.md](../../AGENTS.md), [SMOKE.md](../../SMOKE.md)). No incident log exists | Zero | Smoke checklist each release; log call-end reason in the pilot |
| O4.2 | Sensitive data never leaks | Passwords, payment numbers or government IDs found in captures, logs, prompts or replays | Known as a rule: redacted at capture ([lessons.md](../lessons.md)). No audit has been run | Zero | Automated scan of stored captures and logs for sensitive patterns each release; manual audit before the pilot |
| O4.3 | Brokers keep automation on | Share of pilot brokers who leave Navigator and replay enabled through the end of the pilot | ⚠ Unknown. No pilot yet | ≥ 80 % of pilot brokers | Settings and usage log; exit interview on any switch-off |
| O4.4 | Brokers see and control what agents do | Share of brokers who can say what an agent is doing and stop it, unprompted | ⚠ Unknown | 100 % of pilot brokers in a task-based test | Short usability test at pilot onboarding and in week 2 |
| O4.5 | Safety is not a reason to say no | Share of prospects who name data safety or consent as a reason not to install | ⚠ Unknown | ≤ 10 % of prospects interviewed | Ask "what would stop you installing this?" in every interview; tally answers |

## Pillar 5 — Prove it with real brokers

| ID | Outcome | Metric | Baseline | Proposed target | Validation method |
|---|---|---|---|---|---|
| O5.1 | The roadmap rests on direct observation | Brokers shadowed or interviewed in the chosen market | Known: 0 recorded in the repository | 5 to 8 US brokers shadowed for a morning, plus 10 interviews with owners and producers at small and medium brokerages, covering auto, home and health | Notes for each session stored with the team; count of completed sessions |
| O5.2 | The assumptions register shrinks | Assumptions in VISION.md moved to confirmed or disproven | Known: 1 of 10 resolved (A2, the first market, by founder decision) | ≥ 6 of 10 resolved, including A1, A4/P1 and P3 | Update VISION.md's register after each round; each change links the session that settled it |
| O5.3 | Real brokers use Amor on real calls | Active pilot brokers, each with ≥ 10 Amor-assisted calls per week | Known: 0. Private MVP with demo data only | 3 to 5 active pilot brokers for at least 4 consecutive weeks | Call logs per broker per week |
| O5.4 | Someone will pay | Pilot brokers who agree to a paid plan or a signed letter of intent | Known: 0 named customers ([VISION.md](./VISION.md)) | ≥ 2 brokers or brokerages | Signed agreement or letter of intent |
| O5.5 | Priorities follow evidence | A ranked list of problems P1 to P7 by severity and frequency, with the pillar order reviewed against it | Known: none. Pillar order is a bet | Ranked list published and pillar order confirmed or changed after the first interview round | Synthesis document from interviews; STRATEGY.md updated if the order changes |

---

## Unknown baselines to establish first

Most targets above depend on numbers nobody has measured yet. These are the ones to collect before the pilot, roughly in this order:

| Baseline | Needed by | How to collect |
|---|---|---|
| Minutes and forms per quote, done manually | O1.1, O1.3 | Broker shadowing (Pillar 5) |
| Share of quotes that need a callback | O1.2 | Broker shadowing; ask about the last 20 quotes |
| Manual form error rate | O1.4 | Broker review of a sample of their own recent submissions |
| Minutes spent preparing for a call | O2.2 | Broker shadowing |
| On-time follow-up rate for renewals and proposals | O2.4 | The broker's CRM or spreadsheet history |
| Hours per week on repetitive routines | O3.4 | Self-reported list and time log of the three most repetitive weekly tasks |
| UI stall rate during calls | O1.5 | Renderer long-task logging on the builder's own daily use |
| Replay success rate | O3.2 | Replay outcome logging on internal use |
| Trust and install objections | O4.3, O4.5 | Interview question in every session |

## Instrumentation needed

None of these events are logged today. A minimal pilot log should record, per call: call start and end, end reason, profile source and load time, quote request and quote read-back times, on-call or callback flag, and action items kept, edited or deleted. Per lesson and skill: capture, learn, approval and each replay's outcome. Logs must follow Pillar 4: no sensitive values, and nothing that would breach local recording or data-protection rules in the first market.

## Decisions that affect these targets

- **First market** (A2). **Decided:** the US, small and medium brokerages, auto, home and health. O1.1 to O1.4 are measured on US carrier portals or comparative raters, and the pilot log follows US recording-consent and insurance data rules. Targets may need setting per line, since auto, home and health quote differently.
- **First carrier sites** for Navigator. O1.1's target is per site and may differ by site.
- **First customer data source**. Determines whether O2.1 and O2.4 are measurable.
- **Whether Navigator confirms before submitting.** A confirmation step slows O1.1 but may raise O4.3.
