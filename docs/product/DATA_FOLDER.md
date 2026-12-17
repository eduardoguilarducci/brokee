# Amor's data folder (customer memory, v1)

Amor is the broker's brain: it remembers each customer across calls so the model
can use that as context, instead of re-reading the CRM every time. The CRM stays
the official record. Amor keeps two things next to it:

1. **Evidence**: what happened on each call (transcript, the CRM record as read,
   what was heard, what was saved).
2. **Memory**: one folder per customer with Amor's current picture. Every fact
   says where it came from (`crm`, `call` or `broker`), when, and on which call.

No database yet. Everything is plain JSON / JSONL / Markdown that you can open in
any editor, and the shapes (`schema` field in each file) are meant to load into a
database later almost unchanged.

## Where it lives

`~/Library/Application Support/Amor/data/` on the Mac (Electron's `userData`),
or the folder in `AMOR_DATA_DIR` when set. The panel's **Show in data folder**
button opens it in Finder. These files hold personal data (addresses, birth
dates, licence details): keep the folder out of iCloud and shared drives.

## Layout

```
data/
  README.md
  calls/YYYY/MM/DD/<callId>/
    call.json         who, when, how long, which customer (customerId)
    transcript.json   both sides as Amor heard them: { at (s), speaker, text }
    crm-before.json   the CRM record as Amor read it during the call
    facts.jsonl       one line per thing heard: a change (field, CRM value, heard value, quote)
                      or a mention (vehicle, driver, quote, life event) with the words
    save.json         what the broker saved at hang-up and what the CRM accepted, per part
  customers/<name-xxxx>/
    profile.json      name, phones, CRM link and fields, facts{} with source/date/call,
                      vehicles, drivers, life events, follow-ups, calls
    timeline.jsonl    one event per line: call, crm_update, note, follow_up, quote, mention, new_client
    quotes/<id>.json  carrier, premium, period, line, who said it, status, the words
    memory.md         short summary rebuilt on every change; Amor loads it when the caller is found
```

Source of the shapes: `src/memory/types.ts`. Writer: `electron/amorStore.ts`.

## When Amor writes

- **Hang-up, every call**: `call.json`, `transcript.json`, `crm-before.json` (if the
  caller was found), `facts.jsonl`. The call is attached to a customer only when Amor
  knows who it was (a CRM record or a heard name); an unknown caller's call is kept
  without inventing a customer.
- **Save on the hang-up panel** (existing customer): `save.json`, and the customer's
  profile, timeline and `memory.md`. Ticked changes become facts (`source: call`, or
  `broker` when the broker edited the value).
- **Keep in Amor only**: same as Save, without writing to the CRM.
- **New client saved** (I-21): the created values become facts and the call is
  attached to the new customer.

## Rules

- Never invent a value. A fact without the words or the CRM record it came from is not written.
- Households share phones: a call is matched to a customer by CRM record first, then by
  phone only when the names don't disagree.
- Latest wins: a CRM read after Amor's save is the CRM's newer truth.

## Not in v1

- Model-written summaries (the note and `memory.md` are rule-based today).
- Feeding `memory.md` into live suggestions (it is loaded and shown in the call's Notes tab).
- Retention / deletion rules and encryption at rest (Trust area).
- Structured vehicle and driver updates in the CRM (they go into the call note).
