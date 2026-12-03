# Automations architecture

This page maps what the plugin registers, how the two screens open, where the
task data comes from, and what the tests cover. It is about the code as it is
now; verification status is not repeated here.

## Two halves

- **Server half** — `src/index.ts`. Registers one RPC service,
  `ScheduledRpc.expandPath`, which turns a portable path (for example
  `~/Scheduled`) into an absolute one. The window has no home directory, so it
  asks the server.
- **Window half** — `src/gui.tsx`, built to `dist/gui-experimental.cjs`. The app
  loads that bundle, so it works without a build step. It declares the panel,
  menu item, commands and slots, and holds the UI.

`package.json` points `"."` at `src/index.ts` and `"./gui-experimental"` at the
built bundle.

## Registration map

| Surface | Registration | Details |
| --- | --- | --- |
| Side panel | `ctx.add(Panel, …)`, id `main` | `region: "side"`, `width: 560`; one tab titled **Automations** whose `label` draws the `clock` icon beside the name; mobile menu entry: title Automations, order 45, kind menu, icon clock |
| Panel menu item | `ctx.add(MenuItem, …)`, menu `session.panel`, id `open` | Titled **Automations**, icon `clock`; its `keybind` is the plugin's own command id, `${ctx.id}.open` |
| Command | id `chats` | **Open automation chats for this session** — opens a task's chat, or a picker, or a toast when none are linked |
| Command | id `open` | **Automations**, bound to `mod+shift+s` |
| Command | id `create` | **Schedule a task…**, slash name `schedule`, accepts arguments |
| Slot | `session.header` | The **Automations** button, icon `clock`: unread count and the running spinner |
| Slot | `session.location.menu` | **Schedule a task…** — starts a new task with the composer text |

There is **no Settings page**. The plugin's store is a plugin store, not a
settings schema.

The menu item's `keybind` names the command rather than carrying its own key
combo, so the palette command, the panel menu and `mod+shift+s` all call the
same `open()`.

## Panel first, dialog as fallback

`open(initial?, session?)` in `setup` chooses the surface:

1. If there is a session (the argument, else `ctx.sessions.current()`), it calls
   `ctx.layout.open` with the panel key `` `${ctx.id}:main` `` and the session.
   That reveals the docked panel.
   For the create flow it passes `{ background: true }`, so the chat stays
   behind the panel.
2. If there is no session (Home or a draft), it calls `ctx.dialogs.open` and
   renders the same manager body in a dialog.

A create request travels to the panel as a signal with a nonce: `open()` bumps
the nonce and stores the prompt and session; an effect in `ScheduledPanel`
consumes it and switches the panel to the form. When the dialog path is taken,
the request is marked consumed instead.

The docked panel keeps its own scope switch, **This session**, which starts on
every time the panel mounts; the choice is not saved. The dialog fallback has no
scope switch and always lists every task.

## Where the task data lives

### The engine (the source of truth)

Each connected server is asked for its own automation list:
`ctx.servers.list()` → `ctx.servers.get(id)` → `client.experimental.automation.list()`.
Rows from several servers are flattened and keyed `${server id}\0${automation id}`.
One failing server only adds an error; the other servers' rows still show. The
list is sorted by status (active, paused, done), then next due time, then update
time.

The plugin stores no task copy of its own. A task that exists only on a server
disappears from the list when that server disconnects.

### The monitor

`createMonitor(ctx)` polls the engine every 10 s and re-checks running/due state
every 5 s. It exposes signals for rows, loading, error, unread, running, and the
row helpers.

A task is **running** from the engine's own run status when the host provides it:
`data.session.status(sessionID)` is fed by the server's `session.execution.*` events
and a connect-time refresh of the engine's active list, so it also covers chats
this window never opened. For a **new child each run** task the chat id is derived
from the automation id and run number (the engine's `Automation.runSessionID`:
`ses_<automation id>_<run>`, all marked with the `ses_aut_` prefix), so its status
belongs to that one run with no attribution needed. For a shared chat that can be
busy with the user's own turn, "running" still requires the busy period to begin
with the task's own run: either the automation's `lastRunAt` or a **Run task** press
recorded by `markStarted` in this window, with `RUN_CLOCK_SLACK_MS` (2 s) of clock
slack and `RUN_START_SLACK_MS` (15 s) for the busy period. A chat that is busy
because someone is typing in it does not count. When the host exposes neither an
engine status nor synced busy times and a run started recently, the panel says
`<task>: run status unknown` rather than calling it idle. A task that is past its
due time is reported as due by name, without a spinner.

The GUI bundle may not import `@opencode/schema`, so the min bundle repeats the
engine's run-chat naming rule in `src/gui.tsx` rather than importing
`Automation.runSessionID` / `isRunSession` from `@opencode/schema/automation`.


### The local store

`Store.global` holds three JSON strings under one state key:

- `seen` — automation id → last run time the user has seen; drives unread counts.
- `history` — row key → up to 20 recent runs (run number, time, outcome, output,
  and the destination chat and prompt when known); the engine exposes only the
  last run.
- `owned` — row key → the session the plugin created for that task, so delete can
  remove a chat it made.

Delete removes a chat only when `owned` names that exact session. The older
fallback ("lives in the configured project directory and its title equals the task name")
is gone: a same-titled user chat is not evidence of ownership and is kept, with
the confirmation and toast naming the chat that stays.

A **new child each run** task (`action.to.subagent`) has one chat per run, created
by the engine and named `ses_<automation id>_<run>`. Deleting such a task
**cascades with confirmation**: the confirmation names the number of run chats,
then the task and those chats in its directory are removed. A run chat the engine
reports as still running is kept so a live run is not cut off, and if the session
list cannot be read the copy says the run chats stay unchecked rather than
claiming they were removed.


## Tests

- `tests/gui_harness.test.mjs` is the only suite that runs the shipped bundle.
  It reads `dist/gui-experimental.cjs` as text, evaluates it with a small
  `require` that maps `@opencode/plugin/gui` to stand-in components, and mounts
  it in a happy-dom window. A stub host (`ctx`) provides servers, stores,
  layout, tabs, dialogs, toasts, notifications and a keybind table; `ctx.add`
  records what the plugin registered. Tests then click the header button, mount
  the panel from its registration, drive stand-in selects and switches, and
  check the engine calls, store writes, toasts and rendered text. The suite
  covers header entry, the automation-chats command, prompt preview and resize,
  details/runs, the Swarm node picker, row action menus and delete, the delete
  ownership guard and child-run cascade, the running spinner (engine status and
  the unknown fallback), and the session scope.
  Because it loads the built file, rebuild before trusting it.
- `src/header.test.ts` covers `targetSessionID` (including the underscore-bearing
  run chat ids), `belongsToSession`,
  `scheduledChatsFor` and recency sorting — the shared definition of "a task
  belongs to this chat".
- `src/run-chat.test.ts` covers `messagesForRun`: which user prompt near a run
  time can be shown as that run's chat preview, and when the preview must stay
  empty.
- `src/paths.test.ts` covers `expandPath` for `~`, `%VAR%`, `$VAR`, `${VAR}`,
  relative values and normalization.

The harness does not reproduce the packaged app: it cannot show real panel
width, real host rendering, or a real automation engine. Its stub components are
the host's API shape, not the host itself.
