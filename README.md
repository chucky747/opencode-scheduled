<p align="center">
  <img src="assets/splice.png" width="224" height="224" alt="Splice, the house mascot: an ink-drawn cyborg with a cable braid and red accents">
</p>

<h1 align="center">OpenCode Automations</h1>

<p align="center">Cron, interval and one-shot automations for OpenCode Desktop.</p>

<p align="center">
  <a href="#installation">Installation</a> ·
  <a href="setup.md">Setup guide</a> ·
  <a href="#documentation">Documentation</a>
</p>

---

A GUI plugin for **OpenCode Desktop** that adds a docked **Automations** side
panel for cron, interval, and one-shot tasks. This build targets the 2.4.3 GUI
plugin packages. It wraps OpenCode's native `experimental.automations` engine;
the plugin does not run its own scheduler and does not patch `app.asar`.

## Features

- **Automations** in the chat header opens the manager even when the current chat
  has no tasks. The **Automations** command in the palette, its `Ctrl+Shift+S`
  keybinding, and the panel menu open it too; **Schedule a task…** in the chat's
  location menu and `/schedule` start a new task.
  **Open automation chats for this session** in the command palette opens the
  only linked chat, shows a picker for several, or shows a short hint if none
  are linked.
- Docked side panel in the session's side region. A dialog is used only as a
  fallback when no session is open (Home or a draft).
- Filters for All / Active / Paused / Done with search.
- **This session** switch at the end of the filter strip: it starts on, so the
  docked panel opens showing only the tasks that belong to the chat it is docked
  in. Turn it off to see every task. It combines with the status filters and
  search, and the tab counts follow the scope. The dialog fallback has no scope
  switch.
- Once, interval, and cron triggers with an explicit timezone.
- **One chat per task**: unless a task targets the current chat, each new task
  gets its own session in the configured Automations project.
- **This session** as a target for a task. It is preselected when the docked
  panel's scope switch is on (it starts on) or when `/schedule` runs in a chat;
  otherwise a new task targets a new chat in the Automations project.
- **Model picker** when creating a task chat, defaulting to the creating chat's
  model.
- **Run task** in the task screen header starts the prompt immediately, with the
  host's busy state on the button while the chat is busy.
- The task screen has one header bar with the task name, status, and **Run task**;
  **Open chat**, **Pause/Resume**, **Edit**, **Duplicate**, and **Delete** are in
  its overflow menu, and each task row in the list has the same menu, so Delete
  and the other task actions are reachable without opening the task. A summary
  line shows the schedule and next run, and the prompt opens as rendered
  Markdown. The icon above it switches between the
  rendered preview and the app's source block with its copy button. Drag the
  lower grip to resize the scrollable preview, or focus the grip and use
  Up/Down. **Details** opens first. **Runs** shows recent runs; select one to
  see its output and, when the prompt and run time match a single conversation
  turn, that turn's chat preview.
- In the panel, the create and edit form has one header bar with a back button, a
  scrolling body, and a fixed footer with **Cancel** and **Create task** or
  **Save task**.
- Task names are unique within a project. Creating a task with an existing name
  is blocked and offers a shortcut to the existing task; scheduling the same
  prompt in the same chat is blocked too.
- New tasks take a name from the prompt's first line until you edit the name, so
  repeated scheduling of the same prompt cannot silently create identical tasks.
- Pause, resume, duplicate, edit-as-recreate, and delete. Deleting removes the
  task's chat only when the plugin's store records that it created that chat for
  the task, and no other task uses it; a task added to an existing chat never
  deletes it, and neither does a same-titled chat that merely lives in the
  configured project folder. The confirmation and toast name the chat that stays.
- Deleting a **new child each run** task removes that task's per-run chats too,
  after the confirmation names how many there are. The chat the task was created
  from is not one of them; a run chat still working is kept.
- Unread counts in the chat header, an unread dot on rows, local recent-run
  history, last output, and a list header that names the running or due task.
  The header button spins only while a task is actually running. Running is read
  from the engine's own run status for the run chat, so a child run counts even
  when this window never opened its chat; a shared chat that is merely busy with
  someone's own turn does not count, and a run that cannot be observed is shown
  as "run status unknown" rather than idle.
- The UI follows the host's own components and tokens: host buttons, icon
  buttons, menus, switches, text inputs, selects, loaders, code blocks, and
  Markdown, with `--v2-*` color tokens so light and dark themes apply. It uses
  underline tabs, no pills, 0.5px hairlines and the app's 440/530 text weights.
- **Open chat** in the task menu still opens the full interactive destination
  chat. Older runs without a recorded destination or an unambiguous match
  show no chat preview.

## Requirements

- OpenCode Desktop with the GUI plugin API. This build targets the 2.4.3 plugin
  packages.
- `experimental.automations: true` in the OpenCode config.
- A local directory for the Automations project, when a task gets its own chat
  there. The plugin creates sessions there, but does not create the directory
  itself.

## Installation

**Let your assistant handle setup.** Copy this prompt into a coding assistant
with repository and terminal access; it is not a shell command:

```text
Read setup.md (plugins/scheduled/setup.md in the monorepo) and the checkout's AGENTS.md when it has one: use the steps for my operating system, dry-run first, preserve my settings and permissions, leave optional Swarm off, let me choose the task directory if needed, then verify the install and show me the result.
```

**Prefer the terminal?** On Linux, follow [Linux setup (Arch and Ubuntu)](setup.md#linux-setup-arch-and-ubuntu).
The public canonical repository `jtmb/opencode-scheduled` continues the original
`chucky747/opencode-scheduled` history. For the existing Windows setup, clone it
into the plugins folder used by your OpenCode config:

```powershell
git clone https://github.com/jtmb/opencode-scheduled.git `
  "$env:USERPROFILE\.config\opencode\plugins\scheduled"
```

Register it and enable the automation engine in `opencode.json`:

```jsonc
{
  "plugins": [
    {
      "package": "./plugins/scheduled",
      "options": {
        "directory": "~/Automations"
      }
    }
  ],
  "experimental": {
    "automations": true
  }
}
```

`options.directory` accepts a portable path. Use `~/Automations`,
`~\Automations`, `%USERPROFILE%\Automations`, or `$HOME/Automations`; an absolute
path also works. A leading `~` becomes the server user's home directory,
`%NAME%`, `$NAME`, and `${NAME}` become environment values (case-insensitive on
Windows, unknown variables left as written), and the result is resolved and
normalized to forward slashes. A relative value is resolved from the server's
working directory. An existing install keeps whatever directory it already
configured (`~/Scheduled` for the original setup); renaming the product does not
move it.

The value is expanded by the plugin's server half over plugin RPC, because the
window half has no home directory or environment of its own. Create the folder
and register it as a project in the app (**Settings → Projects → Add project**);
the plugin creates sessions there and names the project **Automations**. The
create path renames the session's local project in that directory to
**Automations** whenever its name differs, so a project previously named
**Scheduled** or a custom-named project is renamed the next time it creates a
task chat there.

Reload OpenCode:

```powershell
& "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\resources\opencode-cli.exe" reload
```

After the reload, the **Automations** button appears in the chat header and
**Automations** appears in the panel menu. The plugin adds no Settings page.

## Usage

1. Open a chat.
2. Click **Automations** in the chat header to open the manager. Use the
   **Automations** palette command or `Ctrl+Shift+S` for the same view. Use
   **Schedule a task…** in the chat's location menu or `/schedule` to start
   creating a task. For direct chat navigation, use **Open automation chats for
   this session** in the command palette.
3. Choose **New task**, enter a name and prompt, pick the target and model, and
   choose a schedule. **This session** sends the task to the chat you are in; it
   is preselected when the scope switch is on or when you run `/schedule` in a
   chat.
4. Manage the task from the panel. **Run task** in the task screen header starts
   it immediately; **Open chat**, **Pause/Resume**, **Duplicate**, **Edit**, and
   **Delete** are in the task screen's overflow menu and in each task row's menu.
   **Details** opens first; **Runs** shows the output and available conversation
   for the selected run.
5. The panel opens with **This session** on at the end of the filter strip, so it
   lists only the tasks that belong to the current chat. Turn it off to see every
   task; either way it combines with the status filters and search.

**Run task** sends the prompt directly to the task chat. It does not increment
the automation's scheduled run count or last-run fields; those reflect runs by
the automation engine.

## Swarm integration (optional)

When the Swarm plugin is installed and active (it provides the
`opencode-swarm.nodes` contract, version 1), the create form's **New session**
choice gets a **Run on** picker:

- **This machine** (default) keeps today's behavior: a new chat in the
  Automations project on this computer.
- **Another node** asks for a **Project on <node>**. The task chat and the
  automation are created through that server's own connection, so the task runs
  on that node's automation engine, also while this app is closed. Its project
  keeps its own name.
- A node without `experimental.automations` shows **Enable
  experimental.automations on <node>.** and the task cannot be created there.

Automations defines its own copy of the contract token and does not import or
require Swarm. Without Swarm the form looks and works exactly as before. Tasks on
other connected servers already appear in the task list.

## Build

The repository includes `dist/gui-experimental.cjs` so the plugin loads without a
build step. Rebuild after changing anything under `src/`:

```powershell
npx --yes bun install
npx --yes bun run typecheck
npx --yes bun test
npx --yes bun run build
```

`npx --yes bun` fetches Bun when it is not installed; no global Bun is needed.

## Limits

- The GUI plugin API has no top-level sidebar registry. Entry points are the chat
  header button, the panel menu, the **Automations** palette command and its
  keybinding, the mobile menu entry, and the chat's location menu
  (**Schedule a task…**, which starts a new task). The plugin adds no Settings
  page and cannot add a row beside **Projects**.
- A "new child each run" task creates a nested child session per run, not a new
  top-level chat. Deleting the task removes those run chats, found in the task's
  directory, except one the engine still reports as running.

- The automation schema has no model, reasoning-effort, or worktree field. A new
  task chat is created with the model chosen in the form; later runs use that
  chat's current model.
- There is no update endpoint. Editing creates the replacement first, then removes
  the old job; if the old job cannot be removed, the replacement is rolled back.
  Run count still resets.
- Chat ownership is remembered in the plugin's local store on this machine. A
  chat is deleted only when that record names it; without the record the chat is
  kept, even when it sits in the Automations project directory under the task's
  name. On another machine, or after that store is cleared, delete therefore
  keeps every chat.
- The server exposes only the last run. **Recent runs** is a local history
  approximation.
- The GUI plugin API does not expose the session timeline component. A run's
  conversation in the **Runs** tab is a read-only preview from the session
  message store and host Markdown; tool cards, the composer, and the rest of the
  timeline stay in the real chat opened by **Open chat**.
- Jobs run only while the OpenCode server is alive. Missed repeating slots are
  skipped; a missed one-shot runs once when the server comes back.
- Unattended runs can stall on tool approval. Use narrow permissions for the
  recipient chat or a dedicated agent when running without supervision.
- Covered by the local test harness but not yet exercised in the packaged app:
  deleting a task from its row menu, the spinner that turns only while a task
  runs, and the **This session** switch starting on. In Desktop 2.4.2 no
  keyboard-only route was found that opens this panel, so these were not
  checked there.

## Documentation

- [Setup guide](setup.md) — prerequisites, dry run, applied changes, rollback and verification.
- [Architecture](docs/ARCHITECTURE.md) — how the panel wraps the host automation engine.
- [Swarm integration](#swarm-integration-optional) — cross-node tasks, optional and runtime-detected.
- [Limits](#limits) — what is covered by tests and what is not yet exercised in the packaged app.

## You stay in control

The plugin does not run its own scheduler: every job is a native OpenCode
automation, visible in the same panel and cancellable there. Pause, resume, edit,
duplicate and delete stay in the panel, and each task runs in a chat you can
open and read. Nothing is sent to another service. Swarm controls appear only
when Swarm is installed.

## License

MIT

<p align="center">
  <sub>Logo: <code>assets/splice.png</code> from
  <a href="https://github.com/jtmb/computer-use">jtmb/computer-use</a>
  (<a href="https://raw.githubusercontent.com/jtmb/computer-use/main/assets/splice.png">source</a>, MIT);
  448×448 (56 KB) — 2× the 224×224 display size — a high-quality downscale of the 1024×1024 original.</sub>
</p>
