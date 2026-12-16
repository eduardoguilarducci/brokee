# Amor — Product Vision

Status: draft for review · December 2026

This document states who Amor is for, what problem it solves, where it is heading, and why someone would choose it. It is built only from what exists in this repository. Every claim is tagged as either **Evidence** (something the repository shows, with a pointer) or **Assumption** (an inference that still needs validation). Assumptions are collected with validation ideas in [Assumptions register](#assumptions-register).

## Evidence base and its limits

What was reviewed:

- Product and engineering docs: [README.md](../../README.md), [AGENTS.md](../../AGENTS.md), [SMOKE.md](../../SMOKE.md), [docs/amor-shell.md](../amor-shell.md), [docs/lessons.md](../lessons.md), [docs/companion-performance-design.md](../companion-performance-design.md), [docs/design-system/](../design-system/README.md).
- Source code that encodes the domain: data types in [src/api/client.ts](../../src/api/client.ts), intake flow in [src/state/brokerForm.ts](../../src/state/brokerForm.ts) and [src/state/crmScrapeSimulation.ts](../../src/state/crmScrapeSimulation.ts), home and call workspaces, Navigator premise in [src/agent/browserAutomationPremise.ts](../../src/agent/browserAutomationPremise.ts), hub agent prompt in [electron/main.ts](../../electron/main.ts).
- Git history: nine commits between 2026-11-29 and 2026-12-16.

What was **not** found:

- **No direct customer evidence.** There are no interview notes, survey results, support tickets, usage analytics, sales notes, pilot reports or customer quotes in the repository. The only user feedback on record is the builder's own report that "the app is slow in daily use" ([docs/companion-performance-design.md](../companion-performance-design.md)).
- **No real customer data.** Customers, quotes, insights and daily priorities shown in the UI are demo fixtures or flagged `simulated` ([src/state/recentContacts.ts](../../src/state/recentContacts.ts), [src/components/home/DailyPriorities.tsx](../../src/components/home/DailyPriorities.tsx), [src/workspaces/PostCallWorkspace.tsx](../../src/workspaces/PostCallWorkspace.tsx)).
- **Sibling repositories were not reviewed.** The Voicee Go backend (`../voicee/app/voicee`) and the OpenBot fork (`../openbot-apache`) are referenced but are not in this repository.

So this vision describes the product the code is clearly aimed at. It does not yet describe a validated market. The register at the end lists what to test first.

## What Amor is today

**Evidence.** Amor is a private-MVP macOS desktop companion (Electron) for people who sell and service insurance by phone. It combines:

| Capability | What it does | Source |
|---|---|---|
| Telephony desk | Dial, mute, hang up and search contacts over SIP through the Voicee Go backend; live transcript during the call | [README.md](../../README.md), [docs/amor-shell.md](../amor-shell.md) |
| Customer context on call | A customer insurance profile: current and previous policies, carrier, renewal date, annual premium, open quotes, pending actions, last conversation summary, cross-sell opportunities | `CustomerProfile` in [src/api/client.ts](../../src/api/client.ts) |
| On-call intake (Navigator) | While the customer is on the line, an AI agent drives an embedded browser to fill an intake or quote form from call context and read back the quote number, with a 15-second target | [src/state/brokerForm.ts](../../src/state/brokerForm.ts), [src/agent/browserAutomationPremise.ts](../../src/agent/browserAutomationPremise.ts) |
| Quotes and post-call | Quote comparison across carriers (premium, deductible, coverage) and a post-call summary with action items and sentiment, currently simulated | `Quote`, `QuoteCompare`, `InsightsSnapshot` in [src/api/client.ts](../../src/api/client.ts) |
| Daily priorities | Home shows renewals due, pending proposals and new leads; not yet connected to a data source | [src/components/home/DailyPriorities.tsx](../../src/components/home/DailyPriorities.tsx) |
| AI teammates | A hub agent named Amor that answers the user and can create specialist agents | [docs/amor-shell.md](../amor-shell.md), [electron/main.ts](../../electron/main.ts) |
| Lessons (teach by demo) | The user demonstrates a desktop task once (up to 10 minutes); Amor turns it into a reviewed, parameterized skill it can replay | [docs/lessons.md](../lessons.md) |

Product rules the team has already committed to (**Evidence**, [AGENTS.md](../../AGENTS.md), [docs/lessons.md](../lessons.md)):

- Stopping the AI never hangs up a call. Only an explicit hangup ends it.
- Navigation never interrupts calls, browser tabs or agent turns.
- Passwords, payment numbers and government IDs are redacted at capture time and never replayed.
- Agents have full browser and telephony access, so the user must acknowledge a consent notice.
- No continuous screen recording; learning comes from short, bounded demonstrations.

## Target customer

**Primary: the insurance broker who sells and services policies by phone.**

What the repository supports (**Evidence**):

- The domain model is insurance brokerage: policies, carriers, renewals, premiums, quotes across carriers, cross-sell ([src/api/client.ts](../../src/api/client.ts)).
- The home screen is organized around a broker's day: renewals, pending proposals, new leads ([src/components/home/DailyPriorities.tsx](../../src/components/home/DailyPriorities.tsx)).
- Agents are told they work "on a LIVE insurance call" and that the hub coordinates "insurance call context and CRM briefs" ([src/agent/browserAutomationPremise.ts](../../src/agent/browserAutomationPremise.ts), [electron/main.ts](../../electron/main.ts)).
- Code names use "broker" (`brokerForm`, `brokerQuoteNumber`); the repository is named `brokee`.

What is assumed (**Assumption**):

- **A1.** The customer is a small or medium brokerage, not a large carrier call center. In a one-person agency the buyer and the user are the same person; in a medium agency the owner buys and producers or account managers use it. The single-desk Electron app, local CLI agents and one-person consent model suggest the smaller end, but nothing confirms who would pay.

**Decided (founder, December 2026):**

- **A2. The first market is the United States: small and medium insurance brokerages working auto, home and health insurance.** This replaces the earlier inference that Brazil came first. The code still reflects that inference and has to change for US brokers: the dialer turns any 10- or 11-digit number into a +55 Brazilian number ([src/agent/voiceeShortcuts.ts](../../src/agent/voiceeShortcuts.ts)), phone placeholders and demo contacts use +55 numbers, intent routing understands Portuguese ("ligar") and the Navigator is told to click "Enviar".
- **A3.** The broker works on a Mac. Lessons and desktop control currently need macOS Screen Recording and Accessibility permissions.
- **A4.** The broker quotes on several carrier or comparison websites that have no usable API, so browser automation is the practical way in.

## Customer problems

Each problem below is what the product is built to solve. None has been confirmed with brokers yet, so each is an **Assumption** with the code that implies it.

| # | Problem | Implied by |
|---|---|---|
| P1 | Re-typing the same customer details into several carrier or intake forms during or after a call is slow and causes errors. | On-call Navigator intake with a 15-second target and a rule never to invent an ID ([src/agent/browserAutomationPremise.ts](../../src/agent/browserAutomationPremise.ts)) |
| P2 | The broker lacks the customer's full picture at the moment the call starts: policies, renewal date, open quotes, last conversation. | Customer profile card loaded on call ([src/components/CustomerProfileCard.tsx](../../src/components/CustomerProfileCard.tsx)) |
| P3 | Customers wait on the phone, or get called back later, while the broker builds a quote. | Quote read back to the call in seconds; Navigator warmed as the call starts ([src/hooks/useCompanionSession.ts](../../src/hooks/useCompanionSession.ts)) |
| P4 | Renewals, open proposals and new leads slip because nothing surfaces them each day. | "Today's focus" on Home ([src/components/home/DailyPriorities.tsx](../../src/components/home/DailyPriorities.tsx)) |
| P5 | Call notes, follow-ups and cross-sell openings are lost after the call. | Post-call summary, action items, cross-sell field ([src/workspaces/PostCallWorkspace.tsx](../../src/workspaces/PostCallWorkspace.tsx), `CustomerProfile`) |
| P6 | Each brokerage has its own repetitive back-office routines that no off-the-shelf tool automates, and the broker cannot write code. | Lessons: teach once by demonstration, review, replay ([docs/lessons.md](../lessons.md)) |
| P7 | Brokers handle sensitive personal and payment data and cannot risk an assistant leaking or misusing it. | Capture-time redaction, consent notice, cancel never hangs up ([docs/lessons.md](../lessons.md), [AGENTS.md](../../AGENTS.md)) |

Evidence of severity, frequency or willingness to pay for any of these: **none in the repository.**

## Product vision

> Amor is the broker's AI teammate on every call: it listens, knows the customer, does the form-filling and follow-up in the background, and learns the brokerage's own routines by watching them once.

Over time, a broker should be able to:

1. **Start the call already prepared.** The customer's policies, renewal timing, open quotes and last conversation are on screen before "hello".
2. **Quote while the customer is still on the line.** Amor fills carrier and intake forms from what was said and reads back the quote, so the broker keeps the conversation going.
3. **Leave the call with the work done.** Summary, action items and next steps are recorded and become tomorrow's priorities.
4. **Teach Amor anything repetitive.** Show a task once; Amor turns it into a skill the broker reviews, then runs it on request, safely and without replaying secrets.
5. **Stay in control.** The broker can stop the AI at any moment without dropping the customer, and sees what each agent is doing.

Direction of travel (**Assumption**, inferred from roadmap notes such as "later slice" in [docs/lessons.md](../lessons.md) and "not configured yet" on Home): replace demo data with real CRM, carrier and calendar sources; move post-call insights from simulated to real; finish Learn and skill approval; and make performance feel instant in daily use ([docs/companion-performance-design.md](../companion-performance-design.md)).

## Value proposition

**For** insurance brokers who sell and service policies by phone
**who** lose time and sales to re-typing data into carrier sites, preparing for calls and chasing follow-ups,
**Amor is** a desktop AI teammate that joins the call
**that** brings up the customer's context, fills quote forms live, records what happens next, and learns the brokerage's own routines from a single demonstration.
**Unlike** generic CRMs, call recorders or chat assistants (**Assumption**: no competitive analysis exists in the repository),
**Amor** acts in the broker's existing tools while the customer is still on the line, and never puts the call at risk.

Value claims and their status:

| Claim | Status |
|---|---|
| Faster quotes during the call | Built as a demo against one sample Google Form. Not measured with real carrier sites. |
| Better call preparation | Profile data model and UI exist. Fed by demo and simulated data. |
| Fewer dropped follow-ups | Post-call insights simulated; daily priorities use demo numbers. |
| Automation without code | Lesson capture, upload and replay exist. Learn and approval are still to come. |
| Safe by design | Redaction, consent and cancel-never-hangs-up rules are implemented and in the smoke checklist. |

## Assumptions register

None of these has supporting customer evidence yet. Ordered by how much of the vision depends on each.

| ID | Assumption | Why it matters | How to validate |
|---|---|---|---|
| A4 / P1 | Brokers quote on several carrier sites without APIs and lose meaningful time re-typing. | Core of the Navigator value. | Shadow 5 to 8 brokers for a morning; count forms and minutes per quote. In the US, many independent agencies already quote auto and home through comparative raters that fill several carriers from one entry, so observe where re-typing still happens (into the rater, the carrier portal to bind, the agency management system, health enrollment sites). |
| P3 | Quoting while the customer is on the line raises conversion or satisfaction. | Justifies the live, 15-second design. | Ask brokers how often quotes need a callback today and what happens to those leads. |
| A1 | Independent brokers or small brokerages are the buyer and the user. | Sets pricing, onboarding and sales motion. | Interviews with independent brokers and small-agency owners; ask who pays for tools today. |
| A2 | **Decided:** the first market is the US, small and medium brokerages working auto, home and health. | Sets language, carriers, regulation and telephony. | Settled by founder decision (December 2026). Interviews should still confirm which of the three lines to lead with. |
| P2, P5 | Brokers lack customer context at call start and lose follow-ups after. | Drives CRM integration priority. | Ask which CRM or spreadsheet they use and how they prepare for a call. |
| P6 | Brokerages have repetitive desktop routines they would teach an AI by demonstration. | Justifies Lessons investment. | Ask brokers to list their three most repetitive weekly tasks; test one demo-to-skill run. |
| P7 | Data safety is a buying criterion, and the current consent model is acceptable. | Agents get full browser and telephony access. | Ask what would stop them installing it; review US rules for recorded calls (consent rules differ by state) and for insurance and health data. |
| A3 | Target brokers use Macs. | Lessons and desktop control are macOS-only today. | Ask about hardware in the first interviews. |
| — | Brokers will trust an AI to submit forms on their behalf. | Navigator submits without a confirmation step. | Observe reactions in a supervised pilot. |
| — | Amor is meaningfully different from existing broker CRMs and call tools. | Positioning. | Run a competitive review of tools brokers already use in the target market. |

## Open questions for the team

- Who is the first paying customer, by name or profile?
- Which carrier or comparison sites should Navigator support first, replacing the demo Google Form?
- Which CRM or data source should feed the customer profile and daily priorities?
- Should Navigator ask before it submits a form, or is speed worth more than a confirmation step?
- Is the product name Amor, with Voicee as the telephony layer and `brokee` as the repository? A single external name would help positioning.
