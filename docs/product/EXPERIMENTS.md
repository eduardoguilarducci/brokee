# Amor — Experiments

Status: draft for review · December 2026

This document lists the assumptions in Amor's current code and plans that deserve a cheap test, and the experiments that test them. Each experiment names the roadmap item it runs inside, the question it answers, what it decides and the threshold that decides it. The items themselves are in [ROADMAP.md](./ROADMAP.md); the outcomes (O1.1 … O5.5) are in [OUTCOMES.md](./OUTCOMES.md); problem (P1 to P7) and assumption (A1 to A4) IDs come from [VISION.md](./VISION.md).

## How to use this

- **Run the experiment before building out the item it tests.** Every roadmap initiative is a bet; the experiment is the cheapest way to learn whether to invest further.
- **Write the threshold down before the result comes in**, and do not move it afterwards. If the result lands near the threshold, say so in the readout rather than re-drawing the line.
- **Record the result here.** Update the status and result columns, link the notes that support it, update VISION.md's assumptions register where an assumption is settled, and re-score the affected items in ROADMAP.md and [roadmap/roadmap.json](./roadmap/roadmap.json).

---

## Assumptions worth challenging

Each of these is built into the current code or plan. None is proven wrong; each deserves a cheap test before more is built on it.

| # | Assumption in the current plan | Challenge | Tested by |
|---|---|---|---|
| C1 | Amor must be the phone. Calls go through Amor's own SIP line via Voicee. | Brokers may run their customer conversations on their own mobile number or messaging apps, and switching numbers is a large adoption cost. If so, Amor's value has to reach calls it does not place. | E1 |
| C2 | Navigator has to be fast enough to quote during the call. | The value of quoting on the call (P3) is untested. A quote ready two minutes after hang-up, sent by message, may convert just as well and remove the 15-second constraint. | E3 |
| C3 | Automation is the product. | For the first pilot, a person can do the Navigator and follow-up work behind Amor's interface. That tests whether brokers want the outcome before we pay for reliable automation on each carrier site. | E3 (the concierge pilot itself) |
| C4 | Customer context needs a CRM integration. | Many small brokers may keep customers in spreadsheets or carrier portals. A CSV import, or Navigator reading the broker's existing system in the browser, may beat an API integration. | E2, plus the tools question in E1 |
| C5 | Brokers will teach Lessons by demonstration. | Brokers may not have the time or patience to demonstrate tasks. The first skills could come from Navigator runs that already succeeded, or be recorded by the team during onboarding. | E6 |
| C6 | Navigator should submit the form. | Stopping at the final review screen, with the broker clicking Submit, may raise trust (O4.3) at a small cost in speed (O1.1), and removes the risk of a wrong submission to a carrier. | E5 |
| C7 | We need analytics before the pilot. | A local, append-only event log extending the backend journal is enough for 3 to 5 brokers. A third-party analytics product would also conflict with Pillar 4. | Build the minimal log (I-01) and check it answers every OUTCOMES.md metric |
| C8 | The broker uses a Mac (A3). | Lessons and desktop control are macOS-only. If US brokers mostly use Windows, Pillar 3 is blocked for them, but Navigator (browser-only) is not. | E1 |
| C9 | Brokers re-type customer details into several carrier sites (A4/P1). | Many US independent agencies quote auto and home through comparative raters that fill several carriers from one entry. The re-typing Amor removes may be into the rater, the carrier portal to bind, the agency management system or health enrollment sites, not into each carrier. | E1, plus I-12 |
| C10 | One product fits auto, home and health brokers. | Auto and home are property and casualty lines with raters and carrier portals; health runs on enrollment platforms and open-enrollment seasons, carries health data, and may be a different broker. Leading with all three at once may spread the pilot thin. | E1 |
| C11 | Navigator only needs Amor's embedded browser. | Brokers' work lives in their own apps and signed-in browser sessions: raters, agency management systems, carrier portals. A computer-use agent that acts on the broker's own Mac during the call, as OpenAI's Sky does for general Mac users, may reach far more of it, at a higher cost in speed, reliability and trust. | E7 |
| C12 | Open-source agents that are days old are a safe base for L-04. | Freefall and Opensky both started in December 2026. Their interfaces, safety model and maintainers may change or stall, and Freefall's Mac app is not yet signed. Amor may need its own fork and a way to swap either one out. | E7 |
| C13 | Web CRMs can be driven from Amor's embedded browser (D-07). | Some agency systems draw screens as images or canvas, nest frames, expire sessions quickly or ask for MFA often. If the page structure can't be read, or sessions don't last between calls, a screen-streaming agent (L-04) may be needed for the CRM after all. | E8 |
| C14 | The broker's own phrases are reliable triggers. | Brokers may not say "let me find your record" out loud, or may say it in many ways. Lookup on ring covers reads; writes may need another trigger, such as a button. | E8, then the pilot (I-03) |
| C15 | Brokers will connect their CRM after the first call, without it being an onboarding step (D-06). | Brokers may dismiss the prompt and never open Settings, so the CRM moment never happens. | Pilot (I-03): share of brokers with a connected CRM by the end of week 1 |

---

## Experiments

| ID | Horizon | Runs inside | Question | Decides | Threshold | Cost | Status |
|---|---|---|---|---|---|---|---|
| E1 | Now | I-02 shadowing and interviews | Where do US broker conversations happen, on what hardware, with which quoting tools, and in which lines? | Whether Amor must reach calls it does not place; whether Lessons can stay macOS-only; where re-typing really happens; which line leads the pilot | Under half of customer conversations on phone calls → re-scope Pillar 1 around messages. Pilot leads with the line where observed re-typing minutes per quote are highest | None beyond I-02 | Not started |
| E2 | Next | I-07 customer context | Is a spreadsheet import enough customer context? | Whether to build a CRM integration (L-02) at all | Profile populated on ≥ 80 % of calls to existing customers (O2.1) | Days | Not started |
| E3 | Next | I-03 concierge pilot | Does quoting during the call matter, and will brokers pay? | Whether the 15-second live constraint is worth its cost; first reading of O5.4 | On-call quotes convert at least 10 points better, or brokers strongly prefer them; ≥ 2 of 5 brokers pay | Team time over 4 weeks | Not started |
| E4 | Next | I-05 first carrier site | Generic Navigator or a recorded skill per carrier site? | How I-05 scales to more sites (L-01) | Pick the one with the better p90 time and fewer field errors | Days | Not started |
| E5 | Next | I-03 concierge pilot | Should Navigator submit, or stop at review? | Decision D-04 | Keep auto-submit only if O4.3 stays ≥ 80 % and field errors are zero | None beyond the pilot | Not started |
| E6 | Next | I-03 concierge pilot | Will brokers teach Amor themselves? | Whether I-09 leads with self-service capture, or with team-recorded and Navigator-derived skills | Fewer than half record a lesson unprompted by week 3 → lead with team-recorded and Navigator-derived skills | None beyond the pilot | Not started |
| E8 | Next | I-15 CRM autofill | Is Amor's embedded browser at least as fast and reliable on a web CRM as Freefall and Opensky streaming the screen? | Whether D-07 stands, or CRM work moves onto L-04 | Embedded median no slower than screen streaming; record open before the lookup phrase on ≥ 80 % of calls when started on ring; zero values in the wrong field | Days | Not started |
| E7 | Later | L-04 Navigator on the whole Mac | Can Navigator, built on Freefall and Opensky, act on call intent fast and safely enough in the broker's own apps? | How L-04 splits the work between Freefall and Opensky, and whether Navigator goes beyond the embedded browser | Over 20 scripted calls: intent right on ≥ 90 %, task within O1.1's 60 s median, zero actions outside approved apps | One to two weeks | Not started |

## Experiment cards

### E1 · Channels, hardware, tools and lines

- **Hypothesis.** Most of a US broker's customer conversations happen on phone calls, on a Mac, and quoting still involves re-typing the same details into several systems.
- **Method.** In every I-02 session with a small or medium US brokerage: "Which channel did your last 20 customer conversations happen on?", "What computer do you work on?", "Which rater, agency management system or enrollment site do you quote in?", and the split of their book across auto, home and health. Observe where details are typed more than once.
- **Measure.** Share of conversations by channel; share of brokers on macOS; tools by line; re-typing minutes per quote by line.
- **Threshold.** Under half on phone calls → re-scope Pillar 1 around messaging. Most brokers on Windows → Navigator continues, Lessons (I-09) waits. The pilot leads with the line that shows the most re-typing per quote.
- **Tests.** C1, C8, C9, C10, A3.

### E2 · Spreadsheet import as customer context

- **Hypothesis.** A CSV of customers, policies and renewal dates gives brokers enough context at call start.
- **Method.** Import one or two brokers' spreadsheets and run for a week.
- **Measure.** O2.1: share of calls to existing customers with a profile populated from real data before the call connects.
- **Threshold.** ≥ 80 % → keep the import and skip L-02. Below → build L-02 for the CRM interviews show is most common.
- **Tests.** C4.

### E3 · Quoting on the call, and willingness to pay

- **Hypothesis.** Quotes returned during the call convert better than quotes sent shortly after, and brokers will pay for the result.
- **Method.** Inside the concierge pilot, alternate quote requests: half returned on the call, half sent by message within 10 minutes after hang-up. Charge a small fee from week one.
- **Measure.** Conversion by mode; broker preference in the exit interview; brokers who pay or sign a letter of intent (O5.4).
- **Threshold.** On-call converts ≥ 10 points better or brokers strongly prefer it → keep the 15-second live constraint. ≥ 2 of 5 brokers pay → proceed to Later.
- **Tests.** C2, C3, P3.

### E4 · Generic Navigator versus a recorded skill per site

- **Hypothesis.** On a carrier site that rarely changes, a recorded Lesson is faster and more predictable than the model working the page out each time.
- **Method.** Run both on the first real carrier site for the same 20 quotes.
- **Measure.** p90 time and field errors per run.
- **Threshold.** Pick the one with the better p90 time and fewer field errors; it becomes the approach for L-01.

### E5 · Submit, or stop at review

- **Hypothesis.** Stopping at the review screen raises trust more than it costs in speed.
- **Method.** Alternate the two modes per broker week in the pilot.
- **Measure.** O4.3 (brokers who keep automation on), field errors per submitted form, O1.1 time.
- **Threshold.** Keep auto-submit only if O4.3 stays ≥ 80 % and field errors are zero. Settles D-04.
- **Tests.** C6.

### E6 · Will brokers teach Amor themselves

- **Hypothesis.** Brokers will record lessons unprompted once they see one replay.
- **Method.** Offer Lessons to pilot brokers, and also offer to record a routine for them.
- **Measure.** Brokers who record a lesson unprompted, against those who accept one recorded for them.
- **Threshold.** Fewer than half record unprompted by week 3 → I-09 leads with team-recorded and Navigator-derived skills.
- **Tests.** C5.

### E7 · Navigator on Freefall and Opensky, acting on call intent

- **Hypothesis.** Navigator built on Freefall and Opensky, driven by intents recognised from the live transcript, can complete a broker's on-call tasks in their own apps fast and safely enough to beat Navigator's embedded browser.
- **Method.** Fork both projects at a tested commit. Wire Opensky's accessibility-first pointing into Amor's Electron main process, and run Freefall's brain as a local sidecar driven through its MCP server. Run 20 scripted calls on a pilot broker's Mac against the tasks I-10 measured, with the broker approving the app list, once with each project leading and once combined. Note how often each fork needed patching to keep up with upstream.
- **Measure.** Intent recognition accuracy, time from intent to task done (O1.1), field errors (O1.4), actions outside the approved apps, broker interventions (O4.4).
- **Threshold.** Intent right on at least 90 % of calls, task done within a 60 s median, and zero actions outside approved apps → build L-04 on the winning split. Otherwise Navigator stays browser-only and Amor keeps watching both projects.
- **Tests.** C11, C12, C8, C9.

### E8 · Embedded browser versus screen streaming on a web CRM

- **Hypothesis.** For a web CRM, Amor's embedded browser, reading the page structure and replaying a recorded lookup, is at least as fast as a screen-streaming agent, and more reliable and private.
- **Method.** On one demo web CRM, then on the first pilot broker's CRM, run 20 times each: (a) "find the customer by phone and open the record", (b) "stage three fields from a transcript" (address, date of birth, vehicle). Compare three setups: the embedded browser with model-driven steps, the embedded browser replaying the recorded lookup, and Opensky and Freefall driving the same CRM in a normal browser by streaming the screen. Start the lookup on ring in 20 scripted calls and note whether the record is open before the broker's lookup phrase.
- **Measure.** Median and p90 time per task; share of calls where the record was open before the lookup phrase; values in the wrong field; how often a replay step needed a model repair; sign-outs and MFA prompts per day.
- **Threshold.** Embedded median no slower than screen streaming, record open before the lookup phrase on ≥ 80 % of calls, zero values in the wrong field → D-07 stands and I-15's write path is built. Screen streaming > 30 % faster at the median, or the embedded browser can't drive the pilot CRM → revisit D-07 and move CRM work onto L-04.
- **Tests.** C13, C14, D-07.

## Results log

| Date | Experiment | Result | Decision taken | Notes |
|---|---|---|---|---|
| — | — | No experiment has run yet | — | — |
