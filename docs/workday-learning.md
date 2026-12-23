# Learn from my work

Amor records a few days of someone's work, finds the tasks they repeat, and turns each one into a workflow it can run. It works on macOS and Windows. The screen is **Lessons → Learn from my work**.

A [Lesson](./lessons.md) is one task shown on purpose. This is the opposite: nobody demonstrates anything, and Amor has to find the tasks itself. Both end as the same lesson format and use the same runner.

## How it works

1. **Record.** On each click, filled field or shortcut, Amor asks the system (Accessibility on macOS, UI Automation on Windows) which control was used, and takes a picture of the active window at most every 3 seconds. There is no video. Recording ends by itself after 3 days with real activity (at least 50 actions), or 7 calendar days. It survives restarts, shows in the menu bar or notification area, and can be paused there.
2. **Find.** [`miner.ts`](../src/watch/miner.ts) looks for action sequences that happened at least 3 times, tolerating skipped steps and interruptions. No model is involved, so it is free and repeatable.
3. **Name.** If a model is set up in Settings, it gets one request with all the steps and returns titles, descriptions and input names. It can't change the steps. Without a model, the names are automatic.
4. **Review.** The person renames, saves or dismisses each one.
5. **Run.** Amor asks for the values that change, then does the steps up to the first save, send, submit, pay or delete. The person does that one.

## What is kept

| Data | Where | Until |
|------|-------|-------|
| Actions: app, page address without ids or query, control name, kind of value, keyed fingerprint of the value | Encrypted on the computer | 7 days after recording ends |
| Pictures of the active window (up to 2 GB) | Encrypted on the computer | 7 days after recording ends |
| Found workflows, not yet saved | Encrypted on the computer | The next recording, or Delete everything |
| Saved workflows: steps only, no values | Lesson catalog, on the hub | The lesson is deleted |

- Typed text is held in memory until the field is done, then only its shape (phone, date, name…) and a fingerprint are written. Password, card and government-id fields don't even get a fingerprint.
- **Pictures are the sensitive part**: they show whatever the window shows, including customer details. No picture leaves the computer.
- The key is random for each recording and is sealed by the macOS Keychain or Windows DPAPI.
- Apps and sites on the private list, private browsing windows and Amor itself leave no trace. A browser window whose address can't be read is not photographed.
- Lesson capture and workflow runs put the recording on hold.

## Stopping before a save

The skill text tells the model where to stop. [`guard.ts`](../src/watch/guard.ts) enforces it: for learned workflows it refuses clicks on controls named save, send, submit, delete and similar, save and send shortcuts, clicks by screen position, and Enter unless the person used it in that task. It works from English control names.

## Limits

Both systems:

- Typed characters are read with a US keyboard layout. This affects the kind of value, not the steps.
- A workflow learned on one system may not run on the other: apps, control names and shortcuts differ.

macOS:

- Web pages are only readable once the browser exposes its accessibility tree. Amor asks Chromium browsers for it, which can affect window-management tools.
- The desktop runner reads 8 levels and 180 controls of a window. Large web pages in Chrome can exceed that.
- macOS asks from time to time whether Amor may keep recording the screen. That prompt can't be turned off.

Windows:

- There are no permissions to grant. Amor can't read or operate an app that runs as administrator unless Amor does too.
- The helper that reads controls is C# source ([`winUia.cs`](../electron/winUia.cs)) that Windows PowerShell compiles at start. A company policy that restricts PowerShell (Constrained Language Mode) blocks it.
- A window is read up to 400 named controls.

## Testing on Windows

`npm run test:windows` needs a Windows desktop. It records four rounds of real mouse and keyboard input in a small form app, learns the task, runs it again, checks that it stops before saving, then reads and fills a page in Edge. CI runs it on every pull request (`windows-desktop`). It doesn't start the whole Amor app.

## Code

| Module | Role |
|--------|------|
| [`src/watch/`](../src/watch/) | Pure logic: values, miner, naming, lesson building, guard. `sampleWork.ts` simulates three workdays for tests. |
| [`electron/workdayRecorder.ts`](../electron/workdayRecorder.ts) | Life of a recording. No Electron imports, so all of it is tested. |
| [`electron/workdayCapture.ts`](../electron/workdayCapture.ts) | Input events and pictures, on both systems. |
| [`electron/macReader.ts`](../electron/macReader.ts), [`electron/winDesktop.ts`](../electron/winDesktop.ts) | Which control is where, on macOS and Windows. The Windows one also clicks and types. |
| [`electron/watchVault.ts`](../electron/watchVault.ts) | Encrypted storage. |
| [`electron/workdayService.ts`](../electron/workdayService.ts) | Key storage, menu bar or notification area, IPC, saving. |
