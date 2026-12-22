# Learn from my work

Amor records a few days of someone's work, finds the tasks they repeat, and turns each one into a workflow it can run. The screen is **Lessons → Learn from my work**.

A [Lesson](./lessons.md) is one task shown on purpose. This is the opposite: nobody demonstrates anything, and Amor has to find the tasks itself. Both end as the same lesson format and use the same runner.

## How it works

1. **Record.** On each click, filled field or shortcut, Amor asks macOS Accessibility which control was used, and takes a picture of the active window at most every 3 seconds. There is no video. Recording ends by itself after 3 days with real activity (at least 50 actions), or 7 calendar days. It survives restarts, shows in the menu bar, and can be paused there.
2. **Find.** [`miner.ts`](../src/watch/miner.ts) looks for action sequences that happened at least 3 times, tolerating skipped steps and interruptions. No model is involved, so it is free and repeatable.
3. **Name.** If a model is set up in Settings, it gets one request with all the steps and returns titles, descriptions and input names. It can't change the steps. Without a model, the names are automatic.
4. **Review.** The person renames, saves or dismisses each one.
5. **Run.** Amor asks for the values that change, then does the steps up to the first save, send, submit, pay or delete. The person does that one.

## What is kept

| Data | Where | Until |
|------|-------|-------|
| Actions: app, page address without ids or query, control name, kind of value, keyed fingerprint of the value | Encrypted on the Mac | 7 days after recording ends |
| Pictures of the active window (up to 2 GB) | Encrypted on the Mac | 7 days after recording ends |
| Found workflows, not yet saved | Encrypted on the Mac | The next recording, or Delete everything |
| Saved workflows: steps only, no values | Lesson catalog, on the hub | The lesson is deleted |

- Typed text is held in memory until the field is done, then only its shape (phone, date, name…) and a fingerprint are written. Password, card and government-id fields don't even get a fingerprint.
- **Pictures are the sensitive part**: they show whatever the window shows, including customer details. No picture leaves the Mac.
- The key is random for each recording and is sealed by the macOS Keychain.
- Apps and sites on the private list, private browsing windows and Amor itself leave no trace. A browser window whose address can't be read is not photographed.
- Lesson capture and workflow runs put the recording on hold.

## Stopping before a save

The skill text tells the model where to stop. [`guard.ts`](../src/watch/guard.ts) enforces it: for learned workflows it refuses clicks on controls named save, send, submit, delete and similar, save and send shortcuts, clicks by screen position, and Enter unless the person used it in that task. It works from English control names.

## Limits

- Web pages are only readable once the browser exposes its accessibility tree. Amor asks Chromium browsers for it, which can affect window-management tools.
- The desktop runner reads 8 levels and 180 controls of a window. Large web pages in Chrome can exceed that.
- Typed characters are read with a US keyboard layout. This affects the kind of value, not the steps.
- macOS asks from time to time whether Amor may keep recording the screen. That prompt can't be turned off.

## Code

| Module | Role |
|--------|------|
| [`src/watch/`](../src/watch/) | Pure logic: values, miner, naming, lesson building, guard. `sampleWork.ts` simulates three workdays for tests. |
| [`electron/workdayRecorder.ts`](../electron/workdayRecorder.ts) | Life of a recording. No Electron imports, so all of it is tested. |
| [`electron/workdayCapture.ts`](../electron/workdayCapture.ts) | macOS input, Accessibility and pictures. |
| [`electron/watchVault.ts`](../electron/watchVault.ts) | Encrypted storage. |
| [`electron/workdayService.ts`](../electron/workdayService.ts) | Keychain, menu bar, IPC, saving. |
