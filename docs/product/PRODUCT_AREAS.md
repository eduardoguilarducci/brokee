# Amor — Product areas

Status: decided 2026-12-17 · Source: the founder's product-organization brainstorm, December 2026

This document splits Amor's app into **product areas**: where each piece of work lives and what has to be true before it can start. It exists to organize and guide execution. It doesn't decide pricing or packaging, and it doesn't set team ownership.

Product areas are a second axis next to the strategic pillars in [STRATEGY.md](./STRATEGY.md):

- **Strategic pillar** (P1 … P5) answers *why* we build something: win the live call, know the customer, teach once, trust, prove it.
- **Product area** answers *where it lives* in the app: Setup, Communications, Navigator, Brain, Trust.

Every roadmap item has exactly one of each. The area is the `area` field in [roadmap/roadmap.json](./roadmap/roadmap.json), and the board has a **Product areas** view.

## The shape

```
                 ┌───────────────── Trust (built alongside every area) ─────────────────┐
                 │                                                                      │
 Account & Setup ──> Communications ──────> Navigator ──────────> Brain
  (foundation)       what is said and sent   what Amor does         what Amor knows
                     on the call             in other systems       and learns
```

There is one foundation, three product pillars and one cross-cutting area. The order follows how data moves on a call. Navigator can't fill a CRM without a transcript from Communications, and the Brain can't learn without call history and Navigator's actions. That makes it a build order, but not a waterfall: each area ships a **thin slice** that makes the next one possible, and the team comes back later to deepen it.

## The areas

### Account & Setup (foundation)

- **Covers:** passwordless sign-in with an email code, linking and verifying the broker's phone number (Twilio Verify), permissions asked at the moment they're needed, the CRM link in Settings (D-06), and later billing and team seats.
- **Done when:** a new broker places their first helped call in under 3 minutes.
- **Why it isn't a pillar:** brokers don't pay for setup. It's the way in. Treating it as a pillar would give it pillar-sized investment, when its only job is time to first value. (Decided 2026-12-17.)
- **Roadmap:** I-19 (CRM in Settings, first goal), I-14.

### Communications

- **Covers:** everything that moves between the broker and the customer. That means calls from the broker's own number, live transcription, SMS, the photos and documents the customer sends, and the call journal.
- **Done when:** nothing the customer says or sends is lost.
- **Roadmap:** I-13, I-06, I-16, I-17, L-03.

### Navigator

- **Covers:** everything Amor *does* in other systems. That means CRM lookup and autofill in Amor's embedded browser (D-07), recorded workflows, carrier portals, comparative raters, quotes, and later the broker's whole Mac (L-04).
- **Done when:** the broker stops re-typing.
- **Why it's split from "Copilot":** the original idea of a "Copilot" mixed *knowing* (live suggestions) with *doing* (clicking and typing in other systems). The doing part is the hard engineering, and if both lived in one area it would swallow the roadmap. Navigator is only the doing part. Live suggestions belong to the Brain.
- **Roadmap:** I-18, I-20 (first goal), I-04, I-05, I-15, D-06, D-07, L-01, L-04.

### Brain

- **Covers:** everything Amor *knows*, in three layers that each have their own owner and privacy rule:
  1. **Customer memory**: what Amor knows about *this customer* across calls, messages and media. The customer's record owns it.
  2. **Agency playbook**: carrier preferences, underwriting rules, scripts, and routines taught once (Lessons). The agency owns it.
  3. **Broker style**: how *this* broker talks and handles follow-ups. The broker owns it. It never leaks to other brokers or agencies.
- **Live suggestions** during the call ("ask about the teen driver", "this customer's renewal is next month") draw on all three layers, so they live here.
- **Done when:** Amor handles the second call with a customer better than the first.
- **Roadmap:** I-07, I-08 (customer memory), I-09 (playbook), L-02, L-05 (playbook and style).

### Trust (cross-cutting)

- **Covers:** recording consent by state (some US states require everyone on the call to consent), texting rules (TCPA), sensitive-data redaction, an audit log of what Amor read and typed, undo, and data retention.
- **Done when:** a broker can see, stop and undo anything Amor did, and every call and message follows US rules.
- **Why it's an area:** a product that listens to calls and types into systems of record can't leave trust to the end. If nobody owns it, it ships last. Trust has few items of its own because it acts as a gate on the other areas.
- **Roadmap:** I-11.

### Discovery & pilot (not a product area)

Research, measurement and the concierge pilot: I-02, I-12, I-01, I-10, I-03, D-01. This work proves what to build, and it isn't part of the app. It still needs a home on the board, so it gets one, labelled as not a product area.

## Focus for the first 10 US brokers

Decided 2026-12-17:

| Area | Depth for the first 10 brokers | Items |
|---|---|---|
| Account & Setup | Thin: email code, verified number, microphone | I-14 |
| Communications | **Done really well** | I-13, I-16, I-17 |
| Navigator | Thin slice: the CRM autofill moment, starting with finding the caller (first goal) | I-20, then I-15 (plus I-05 for the first carrier site) |
| Brain | Plain customer memory only | I-07, I-08 |
| Trust | Gate before the first pilot call | I-11 |

**Communications' pilot bar.** "Done really well" means three tests pass on pilot calls:

1. **Calls never fail.** A broker trusts Amor with real customer calls from their own number, with no dropped calls and no delays they can hear (I-16).
2. **The transcript is good enough to act on.** Names, dates of birth, addresses and VINs come through correctly, and Amor says when it's unsure instead of guessing. If this fails, Navigator autofills wrong data (I-16).
3. **Everything the customer sends lands in one place.** SMS, photos and documents all attach to the right customer (I-17).

Other messaging channels, call summaries and smart routing come after the pilot.

## Rules for using the areas

- **One area per item.** If an item seems to belong to two areas, it's probably two items.
- **Thin slices first.** An area's first slice is the smallest thing that lets the next area start.
- **Trust is never "later".** Every item in another area names the trust check it depends on.
- **Areas don't change the scoring.** Score still orders items inside a horizon, and dependencies still decide the horizon (see [ROADMAP.md](./ROADMAP.md)).

## Open question

- **Live suggestions: Brain or Communications?** This document places them in the Brain, because they're knowledge shown during a call. The counter-argument is that they're the core of the call screen. Revisit this once the call screen has a clear owner.
