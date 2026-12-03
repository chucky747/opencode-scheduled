# Automations (opencode-scheduled) — handoff

Last updated: 2026-12-01. Component `plugins/scheduled`: the **Automations** GUI
plugin for OpenCode Desktop (version 0.1.0, package id `opencode-scheduled`).
Product documentation is `README.md`; the code map is `docs/ARCHITECTURE.md`.

## What it is

A docked **Automations** side panel for OpenCode Desktop. A task is a saved prompt
plus a schedule (once, every N minutes/hours/days, or a cron expression) kept in
OpenCode's own `experimental.automations` engine. The plugin runs no scheduler
and patches nothing in the app; it lists each connected server's tasks, creates
and manages their chats, and keeps a local history of runs.

## Current state

- The task-row actions menu with Delete, the spinner that turns only while a
  task is actually running, the panel opening scoped to the current chat, the
  conservative delete rule with the child-run chat cascade, and the
  documentation in this file and `docs/ARCHITECTURE.md` are committed and
  published. The Automations rename is private `7436e8d` plus memory `970f3d5`,
  and public `83e7e88` plus memory `9d44c353`. `dist/gui-experimental.cjs` is
  rebuilt from `src/` and is the file the app loads; rebuild after any change
  under `src/`.
- Delete removes a chat only when the plugin's `owned` store record names that
  exact session. The old "configured project folder and same title" fallback is
  gone: a same-titled user chat is kept, and the confirmation names the chat that
  stays.
- Deleting a **new child each run** task cascades with confirmation to the run
  chats the engine named `ses_<automation id>_<run>`, found by listing the task's
  directory; a run chat still reported running is kept.
- The running spinner reads the engine's `data.session.status` for the run chat,
  so a child run counts in a chat this window never opened. Without an engine
  status and without synced busy times, a recent run start is shown as
  `<task>: run status unknown`, never as idle. A shared chat busy with the user's
  own turn still does not spin.
- Registration: one side panel (`main`, side region, width 560), one
  `session.panel` menu item (`open`, whose `keybind` is the plugin's own
  `<id>.open` command), commands `chats`, `open` (`mod+shift+s`) and `create`
  (`/schedule`), and two slots, `session.header` and `session.location.menu`.
  There is no Settings page.
- Product name (2026-12-01): the user-facing name is **Automations**, matching
  the app's native entry. The package id `opencode-scheduled`, the store keys,
  `ScheduledRpc`, the `${ctx.id}:main` panel key and the `/schedule` slash
  command are unchanged. Every icon-bearing surface (mobile view, `session.panel`
  menu, header button, location menu) uses the native `clock` icon, and the side
  tab's `label` renders that clock beside **Automations** while `title`
  ("Automations") stays the accessible name.
- New task chats are created in a project the plugin names **Automations**
  (`project.update`). The create path renames the session's local project in the
  configured directory whenever its name is not already "Automations", so a
  project previously named "Scheduled" or a custom-named project is renamed on
  the next task-chat creation there. The owner's configured directory is not
  moved: the current install keeps `~/Scheduled`.
- Built against the `@opencode/plugin` and `@opencode/client` 2.4.3 packages
  (`package.json` and `bun.lock`); that is the API of Desktop 2.4.3, where
  `IconName` includes `clock` and `PanelTab.label` exists. The bundle was not
  changed beyond the rebuild.

## Verified locally

These ran on the current files with the headless test harness, which loads the
built bundle with stand-in host components. It is not a run of the packaged app.

| Check | Command | Result |
| --- | --- | --- |
| Types | `npx --yes bun run typecheck` | exit 0 |
| Tests | `npx --yes bun test` | 74 pass, 0 fail, 339 `expect()` calls (includes the new clock/label assertions); before the delete/spinner change the same suite was 67 pass, 0 fail, 305 calls, and the five new harness assertions failed against the old bundle |
| Build | `npx --yes bun run build` | exit 0 |
| Bundle syntax | `node --check dist/gui-experimental.cjs` | exit 0 |
| Bundle identity | SHA-256 of `dist/gui-experimental.cjs` | after the rename and the 2.4.3 bump: `D55C61051243BA0A4085B21EBA570EE5F449F55EDF3BA90EE5C82D4E09633B37`; before: `10D1F92E21FE81821FD932DC68561FE3E65C1BFDBBF1B35E87F37BFE2A4934E9` |

## Not verified in the packaged app

Implemented and covered by the local tests, but not exercised in the running
app: deleting a task from its row menu, the spinner turning only while a task
runs, the **This session** switch starting on, and the new **Automations** name
and `clock` icon in the live sidebar, header and menus. In Desktop 2.4.2 no
keyboard-only route was found that opens this plugin's panel, so those controls
could not be reached for a check; the 2026-12-01 rename was explicitly scoped to
no app launch or reload. Treat them as "implemented, locally tested, not
observed" until a route exists and a check is run.

## Open work, in order

1. Look at the behaviours above in the packaged app once a keyboard or
   accessibility route to the panel exists: deleting a task from its row menu
   (including the child-run cascade), the spinner reading the engine status, the
   **This session** switch starting on, and the **Automations** tab showing the
   `clock` icon beside its name. The native entry's icon was verified as `clock`
   from Desktop 2.4.3 (`app.asar`), not by opening this plugin's panel.
2. The memory note `docs/memory/scheduled-spinner-only-while-running.md` still
   describes the old source (synced busy times only). It needs a
   memory-curator update to name `data.session.status` and the unknown state. Do
   not hand-edit it.
3. The build target is now 2.4.3 (`@opencode/plugin` and `@opencode/client`),
   matching Desktop 2.4.3. On an older host the `clock` icon may not resolve and
   `PanelTab.label` may be ignored; no older host was tested. The engine's
   run-chat naming rule (`ses_<automation id>_<run>`, `ses_aut_` prefix) is
   repeated in `src/gui.tsx` because the GUI bundle may not import that package;
   re-check it if the target moves again.
4. `docs/monorepo-surfaces.md` still records this component as having no
   `HANDOFF.md`; it has one. Build owns that table.
5. The product-name decision is recorded through the reviewed helper as
   `docs/memory/product-name-automations-native-clock-icon.md` (origin
   `user-instruction`, owner request 2026-12-01): the name is **Automations**, the
   sidebar/menu/header/location-menu icon is the native `clock`, and the 2.4.3
   packages are the build target; internal ids and the configured `~/Scheduled`
   directory stay unchanged.
6. `repo_memory.py check plugins/scheduled` reports `source-changed` for the
   three older notes because README, `src/gui.tsx` and the harness changed in this
   rename. Their claims still match the current code; re-verify them on the next
   memory-curator pass. The new note itself has no findings.

## Rerun the checks

```powershell
npx --yes bun run typecheck
npx --yes bun test
npx --yes bun run build
npx --yes bun test
node --check dist/gui-experimental.cjs
```

Run the tests before and after the build; the count above is from both runs.
None of these needs the packaged app.
