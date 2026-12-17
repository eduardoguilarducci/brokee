# Amor — Strategy

Status: draft for review · December 2026

This document turns [VISION.md](./VISION.md) into five strategic pillars. Each pillar says what it commits Amor to, how it moves the product toward the vision, which customer problems and assumptions it rests on, and how we will know it is working.

The vision in one line:

> Amor is the broker's AI teammate on every call: it listens, knows the customer, does the form-filling and follow-up in the background, and learns the brokerage's own routines by watching them once.

**First market (decided, December 2026):** the United States, small and medium brokerages working auto, home and health insurance.

A note on evidence. VISION.md found no customer evidence in the repository: no interviews, analytics or pilot results. So every pillar below is a bet, not a conclusion. Problem IDs (P1 to P7) and assumption IDs (A1 to A4) refer to the tables in VISION.md. Success signals are proposed measures to set up; they are not results.

## The five pillars at a glance

| # | Pillar | Vision outcome it delivers | Problems it addresses |
|---|---|---|---|
| 1 | Win the live call | Quote while the customer is still on the line | P1, P3 |
| 2 | Know the customer, close the loop | Start the call prepared; leave it with the work done | P2, P4, P5 |
| 3 | Teach once, automate forever | Teach Amor anything repetitive | P6 |
| 4 | Trust by design | Stay in control | P7 |
| 5 | Prove it with real brokers | Turns all of the above from assumption into evidence | All, especially A1 to A4 |

Pillars 1 to 4 are what Amor does for the broker. Pillar 5 is how we decide what to build next, and it gates investment in the other four.

These pillars say *why* we build something. Where the work lives in the app (Account & Setup, Communications, Navigator, Brain, Trust) is set out in [PRODUCT_AREAS.md](./PRODUCT_AREAS.md). Every roadmap item has one pillar and one product area.

---

## Pillar 1 — Win the live call

**Commitment.** Amor's core advantage is acting *during* the call. It fills carrier and intake forms from what the customer just said and reads back a quote while the customer is still on the line. Everything about the call experience has to feel instant.

**How it contributes to the vision.** This is the "does the form-filling in the background" part of the vision statement, and outcome 2, "Quote while the customer is still on the line." It is also the clearest point of difference in the value proposition: generic CRMs and call recorders work before or after the call, while Amor acts in the broker's existing tools in the middle of it. If this pillar fails, Amor becomes one more note-taker.

**What it rests on.** P1 (re-typing across carrier forms is slow and error-prone), P3 (customers wait or get called back while a quote is built), A4 (carrier sites have no usable API, so browser automation is the practical way in).

**Where we are.** The Navigator fills one sample Google Form against a 15-second target and reads back the quote number ([src/agent/browserAutomationPremise.ts](../../src/agent/browserAutomationPremise.ts)). The builder reports the app is slow in daily use ([docs/companion-performance-design.md](../companion-performance-design.md)).

**Strategic moves.**

- Replace the demo form with the first two or three real quoting sites US brokers use: carrier portals, and the comparative raters many independent agencies use for auto and home.
- Treat call-time latency as a product feature: Navigator warm before the call connects, no UI stalls during a call.
- Keep the conversation with the broker: Amor works quietly beside the call and never needs the broker to look away for long.

**How we'll know.** Time from "customer gave details" to "quote read back" on real carrier sites; share of quotes finished on the call rather than by callback; form errors per quote compared with manual entry.

---

## Pillar 2 — Know the customer, close the loop

**Commitment.** Amor owns the broker's context before and after each call. The customer's full picture is on screen before "hello", and what happened on the call becomes recorded next steps and tomorrow's priorities, with no extra typing.

**How it contributes to the vision.** It delivers "knows the customer" and "follow-up in the background" from the vision statement, and outcomes 1 ("Start the call already prepared") and 3 ("Leave the call with the work done"). It also turns Amor from a tool used during calls into the place the broker starts and ends each day, which is what makes it a teammate rather than a utility.

**What it rests on.** P2 (missing context at call start), P4 (renewals, proposals and leads slip), P5 (notes, follow-ups and cross-sell openings are lost after the call).

**Where we are.** The data model and UI exist: `CustomerProfile` in [src/api/client.ts](../../src/api/client.ts), the profile card, Home's "Today's focus", and the post-call workspace. All of it runs on demo or simulated data.

**Strategic moves.**

- Connect one real customer data source, chosen from what target brokers actually use (a CRM or a spreadsheet), rather than building many integrations.
- Move post-call summaries and action items from simulated to real, generated from the live transcript.
- Close the loop: post-call action items and renewal dates feed Home's daily priorities directly.

**How we'll know.** Share of calls where the profile was populated from real data at call start; share of post-call action items the broker keeps without editing; renewals and proposals followed up on time.

---

## Pillar 3 — Teach once, automate forever

**Commitment.** Every brokerage has routines no off-the-shelf product covers. Amor learns them from a single, short demonstration, the broker reviews the result, and Amor replays it on request. No code, no consultant.

**How it contributes to the vision.** This is the "learns the brokerage's own routines by watching them once" part of the vision statement and outcome 4. It is what keeps Amor useful beyond the flows we build ourselves, and over time it is the deepest moat: each lesson a brokerage teaches makes Amor more specific to them and harder to replace.

**What it rests on.** P6 (repetitive back-office routines the broker cannot automate), plus A3 (brokers use Macs), since Lessons need macOS Screen Recording and Accessibility permissions today.

**Where we are.** Lesson capture, upload and replay exist; Learn and skill approval are still to come ([docs/lessons.md](../lessons.md)).

**Strategic moves.**

- Finish the loop: capture, learn, broker review and approval, replay.
- Seed it with the routines brokers name most often in interviews (Pillar 5), so the first lessons are ones that matter.
- Let lessons reuse the same browser and form skills as Navigator, so Pillars 1 and 3 strengthen each other.

**How we'll know.** Share of demonstrations that become an approved skill on the first try; skills replayed more than once a week; hours of repetitive work brokers report saved.

---

## Pillar 4 — Trust by design

**Commitment.** Amor has full browser and telephony access, so trust is a product requirement, not a policy page. The broker is always in control, the call is never put at risk, and sensitive data is never captured or replayed.

**How it contributes to the vision.** It delivers outcome 5, "Stay in control," and the value proposition's promise that Amor "never puts the call at risk." It is also what makes Pillars 1 to 3 acceptable: a broker will only let an AI fill forms on a live call, or replay a routine unattended, if they trust it with their customers' data and their own reputation.

**What it rests on.** P7 (brokers handle sensitive personal and payment data), and the open assumption that brokers will trust an AI to submit forms for them.

**Where we are.** Already committed and implemented ([AGENTS.md](../../AGENTS.md), [docs/lessons.md](../lessons.md), [SMOKE.md](../../SMOKE.md)): stopping the AI never hangs up a call; navigation never interrupts a call or agent turn; passwords, payment numbers and government IDs are redacted at capture and never replayed; a consent notice is required; no continuous screen recording.

**Strategic moves.**

- Keep these rules as non-negotiable invariants, checked in every release.
- Make agent activity visible: the broker can see what each agent is doing and stop it at any time.
- Decide, with broker input, whether Navigator asks before it submits a form (an open question in VISION.md).
- Check US rules before any pilot: call-recording consent (some states require every party's consent), insurance privacy and data-security rules, and health-data rules for health lines.

**How we'll know.** Zero incidents of a dropped call or leaked sensitive data; brokers in pilots leave automation switched on rather than turning it off; data safety does not come up as a reason not to install.

---

## Pillar 5 — Prove it with real brokers

**Commitment.** Before scaling any of the above, get Amor into the hands of a small group of real brokers in one market, and let what we observe decide the roadmap.

**How it contributes to the vision.** The vision describes the product the code is aimed at, not a validated market. This pillar is how the vision becomes true rather than just built: it confirms who the customer is, which problems hurt most and which pillar deserves the next unit of effort. It also replaces demo data with real data, which Pillars 1 and 2 need anyway.

**What it rests on.** Every assumption in the VISION.md register, most urgently A4/P1 (time lost re-typing), P3 (value of quoting on the call) and A1 (who buys). A2, the first market, is now decided: the US.

**Strategic moves.**

- The market decision is made: the US, small and medium brokerages working auto, home and health. Make the product ready for it (US English, US phone numbers, US intake forms) before the pilot.
- Run the validation plan in VISION.md: shadow 5 to 8 brokers for a morning, interview independent brokers and small-agency owners, ask about tools, hardware and repetitive tasks.
- Run a supervised pilot with a handful of brokers on real calls, using the success signals from Pillars 1 to 4.
- Run a competitive review of tools brokers already use in that market.
- Keep VISION.md's Evidence/Assumption discipline: when an assumption is confirmed or disproven, update the register.

**How we'll know.** Named first customers; the assumptions register shrinking as items move to Evidence; a ranked list of problems by severity that the pillars are re-prioritized against.

---

## How the pillars fit together

- **Pillar 1 is the wedge.** Quoting on the live call is the sharpest difference from other tools, so it gets priority once a real carrier site is chosen.
- **Pillar 2 makes Amor daily.** Context and follow-up bring the broker back between calls.
- **Pillar 3 is the long-term moat.** It grows with each brokerage and reuses Pillar 1's browser skills.
- **Pillar 4 is the floor.** It is never traded away for speed in Pillars 1 or 3.
- **Pillar 5 sets the order.** If interviews show, for example, that follow-up loss (P5) hurts more than re-typing (P1), Pillar 2 moves ahead of Pillar 1.

## What this strategy deliberately does not do

- Serve large carrier call centers. The single-desk, one-person consent model targets small and medium brokerages (A1).
- Build many integrations at once. One real CRM or data source, and two or three carrier sites, before more.
- Support Windows or Linux before the Mac assumption (A3) is tested.
- Record screens continuously or keep sensitive data to "improve the AI."

## Decisions needed

- ~~Confirm the first market.~~ Decided December 2026: the US, small and medium brokerages, auto, home and health.
- Name the first carrier or comparison sites for Navigator.
- Choose the first customer data source for the profile and daily priorities.
- Decide whether Navigator confirms before submitting a form.
- Settle a single external product name (Amor, with Voicee as the telephony layer).
