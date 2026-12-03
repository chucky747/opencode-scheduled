# Set up Automations (opencode-scheduled)

This is the executable checklist for an agent. The plugin needs no account, key
or credential and runs no service of its own: it is a panel over OpenCode's
native automation engine.

For an existing Windows or macOS checkout, skip to [What this changes](#what-this-changes).

## Linux setup (Arch and Ubuntu)

This installs the public plugin for your local OpenCode Desktop. The base
plugin does not need Swarm, GitHub sign-in, or any secrets. Use Bash for the
commands below. Use `sudo` only for system packages, not to clone, build, or edit
your OpenCode settings.

### 1. Install and check the prerequisites

- **OpenCode Desktop:** This plugin is built against the OpenCode 2.4.3 SDK
  (the packages it uses to talk to Desktop and the server). Check **Settings →
  About** and use a Desktop release compatible with that API and with native
  automations. The [official Desktop downloads](https://opencode.ai/docs/#desktop)
  offer the latest build, not necessarily 2.4.3. A 2.x version alone does not
  prove compatibility; verify the panel in step 5 on the build you install.
  On an existing profile, do the automation safety review below before
  upgrading or launching a different Desktop build against that profile.
  Run `uname -m`: `x86_64` is x64 (`amd64` in the Debian filename); `aarch64`
  is ARM64. Choose the matching file. Run the following from its download
  directory; the examples are for x64:
  - **Ubuntu:** `sudo apt install ./opencode-desktop-linux-amd64.deb`, then
    open OpenCode from your app launcher.
  - **Arch:** `chmod u+x ./opencode-desktop-linux-x86_64.AppImage`, then
    `./opencode-desktop-linux-x86_64.AppImage` as your normal user. If it fails
    with a FUSE error, see the
    [official AppImage FUSE guide](https://docs.appimage.org/user-guide/troubleshooting/fuse.html)
    for Arch's `fuse2` package or the extract-and-run fallback. Keep the app's
    sandbox enabled.
- **OpenCode CLI:** Run `opencode --version` even if `opencode` is already
  installed. It must report **2.x** before you edit any OpenCode settings.
  V1 uses the same command name. If it reports 1.x, follow
  [Migrate from V1](https://opencode.ai/docs/migrate-v1) before installing V2.
  If the CLI is missing, use the [official CLI instructions](https://opencode.ai/docs/#cli):
  for example, `npm install -g @opencode/cli` after installing Node, or the
  standalone Linux binary if your npm install location is not user-writable.
  Recheck the version after installing. The CLI does not replace Desktop.
- **Git and Node.js with npm:** `git --version`, `node --version`, and
  `npm --version` should all print versions. Get Git with `sudo apt install git`
  on Ubuntu (run `sudo apt update` first if needed) or `sudo pacman -S --needed git`
  on an up-to-date Arch system. Use [Node.js 24 LTS](https://nodejs.org/en/download)
  or a newer supported LTS. Node 22 must be at least 22.12 for Vite; do not
  assume the distro's `nodejs` package is recent enough. `npx --yes bun --version`
  should also print a version. It can fetch the Bun runtime from npm without
  installing it globally.

Use Desktop's own local server. Run `opencode service status` as the same Linux
user; make sure the CLI targets that server, not a remote or standalone instance.
Prefer matching CLI and Desktop versions. If the existing server is stopped,
do not start it just to inspect previously disabled jobs.

### 2. Dry run: preview the paths and settings (no config writes)

```bash
config_dir="$HOME/.config/opencode"
plugin_dir="$config_dir/local-plugins/scheduled"
printf 'Config directory: %s\nPlugin checkout: %s\n' "$config_dir" "$plugin_dir"
```

If your OpenCode already uses a different global configuration directory (for
example through an environment override), first confirm the actual directory used
by Desktop and the CLI. Set `config_dir` to that directory and set `plugin_dir`
again with the second line above. Do not set an override just for this install.

Use the existing `opencode.json` **or** `opencode.jsonc` in that directory; if
both exist, inspect both and confirm which file supplies your settings before
editing. If neither exists, plan to create `opencode.jsonc`. Preview adding
the plugin entry shown below. Use `~/Automations` for task chats or choose
another directory; an existing install keeps the directory it already
configured.
If an older entry, a discovered install under `plugins/`, or the target checkout
already exists, stop and resolve it before proceeding; don't add a second copy or
overwrite a checkout.

#### Check existing automations before enabling them

Check the scheduler setting for the installed host, including project and
system overrides. Record its original value if a change is needed. The plugin
targets the 2.4.3 API, where the top-level `automations` key is the setting.
[OpenCode 2.4.3 uses top-level `automations` and defaults to on](https://github.com/anomalyco/opencode/blob/v2.4.3/packages/core/src/config/normalize.ts#L505-L511);
an old `experimental.automations: false` does not keep it off after that
upgrade. If already on, leave the setting alone. Don't switch it on just
to see what jobs exist.

On the already-running local V2 server, list the jobs the host can display:

```bash
opencode api get /api/experimental/automation
```

This is read-only but **not a complete inventory when automations are off**.
[The 2.3.2 server test](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/server/test/automation.test.ts#L181-L201)
shows that turning the setting off hides stored jobs from the unfiltered list.
An empty result or an error does not mean there are no jobs. A job held back
by the disabled scheduler can
[keep its due time and catch up after re-enabling](https://github.com/anomalyco/opencode/blob/v2.3.2/packages/core/src/automation.ts#L577-L580).

Review visible jobs with the owner, including active jobs and their next due
times. Before enabling or upgrading on a non-fresh profile, confirm with the
owner that every job that could start is intended and that any unwanted or
overdue job is already under their control. If stored jobs can't be inspected
safely, leave the engine off unless the owner can confirm the profile has no
previous jobs or can account for them and prevent any unintended run. If the
history is unknown, stop or use a genuinely fresh profile with no existing
OpenCode data. Never pause, delete, edit, or run jobs without the owner's
approval.

### 3. Clone, build and test before activating

```bash
(
  set -e
  mkdir -p -- "$config_dir/local-plugins"
  git clone https://github.com/jtmb/opencode-scheduled.git "$plugin_dir"
  cd "$plugin_dir"
  git status --porcelain
  npx --yes bun install --frozen-lockfile
  npx --yes bun run build
  npx --yes bun test
  npx --yes bun run typecheck
  test -s dist/gui-experimental.cjs
  git status --porcelain
)
```

Both Git status commands should print nothing. Continue only if the build, tests,
and type check exit 0 and `dist/gui-experimental.cjs` exists and is nonempty.
`local-plugins/` is deliberately outside the OpenCode `plugins/` auto-discovery
directory: the build does not activate it.

### 4. Back up, merge and reload

Set `config` in the shell to the file you chose (change `.jsonc` to `.json` if
appropriate). If it already exists, make a private backup before editing:

```bash
config="$config_dir/opencode.jsonc"
if [ -f "$config" ]; then
  (
    set -e
    backup=$(mktemp -- "$config.before-scheduled.XXXXXX")
    cp -- "$config" "$backup"
    printf 'Backup: %s\n' "$backup"
  )
fi
```

Stop if the backup fails or the automation safety review hasn't cleared the
change. In a text editor that supports JSON with comments (JSONC), add the
entry to the existing `plugins` array, or create the array if absent. Do not
replace the file or drop other entries, settings, or comments. For a new file:

```json
{
  "plugins": [
    { "package": "./local-plugins/scheduled", "options": { "directory": "~/Automations" } }
  ]
}
```

Only if the scheduler needs enabling and the safety review cleared it, set the
boolean `true` at the key the installed host supports: top-level `automations`
on 2.4.3 (preserve other keys). An older 2.3.2 host uses
`experimental.automations` instead. Don't add both. If the key for your release
is unclear, stop and confirm it before editing.

Relative plugin paths resolve from the config file that contains the entry.
Create the task directory with `mkdir -p -- "$HOME/Automations"` (substitute the
chosen directory both here and in the config if it differs). For tasks with
their own chat, add that directory in Desktop under **Settings → Projects → Add
project**.

Warn anyone using the same service before saving and reloading: the reload
rebuilds **every loaded location** and can cancel pending permission prompts
or forms in other chats.

```bash
opencode api post /api/location/reload
opencode plugin list
```

The reload succeeds with HTTP 204; the plugin list should show
`opencode-scheduled` from the new local path. If the reload reports an error,
still check the list before doing anything more, and check that the CLI and
Desktop use the same server.

### 5. Check Desktop and roll back if needed

In **Settings → Extensions → Plugins**, check that `opencode-scheduled` is
active. Open a local chat and check that **Automations** opens from its header.
With the owner's approval to create and delete a test job, create a harmless
one-shot task far in the future with **New session** as its target. Check that
the task appears (turn off **This session** if needed) and that **Open chat**
opens its own chat in the chosen project. Delete the test task before it is due.
There is no need to run a model; the build and tests alone do not verify the
packaged Desktop UI.

To roll back, check with the owner which tasks, if any, to pause or delete
**before** unloading the plugin: tasks belong to OpenCode's scheduler, not to
the plugin. Remove only the entry you added and undo your scheduler setting
change (leave it enabled if it was already enabled or other tasks now rely on
it). Remove keys you added only if they are now empty. If the install created the config
and nothing else has changed, remove that new file; restore a backup wholesale
only if it will not erase later edits. Warn other users of the service, run
`opencode api post /api/location/reload` again, and confirm `opencode plugin list`
no longer lists the local install. You can then remove the new clone if it has
no work you need. Keep the task project and its chats unless you intend to
remove them separately.

## What this changes

| Change | Where |
| --- | --- |
| Installs dependencies | `plugins/scheduled/node_modules`, the lockfile unchanged |
| Builds the Desktop bundle | `plugins/scheduled/dist/gui-experimental.cjs` |
| Adds one plugin entry and enables the automation engine | `~/.config/opencode/opencode.jsonc` |
| Uses one directory for task chats | `~/Automations` for a new install; an existing install keeps its configured directory |
| Reloads the app | the running OpenCode Desktop |

The plugin does not patch `app.asar`, start a scheduler or create a project. The
owner registers the configured directory as a project in the app.

## Prerequisites

| Requirement | Check | Expected |
| --- | --- | --- |
| OpenCode Desktop with the GUI plugin API (2.4.3 packages) | **Settings → About** | a compatible Desktop build |
| OpenCode V2 CLI | `opencode --version` (or use the Desktop CLI path shown below) | 2.x before editing settings; for 1.x, see [Migrate from V1](https://opencode.ai/docs/migrate-v1) |
| Bun, fetched by `npx` (Node 20 or newer provides `npx`) | `npx --yes bun --version` | a version prints |
| `automations` (top-level) available in the host | the config schema or the app version | the key is accepted |
| A directory for task chats | `Test-Path ~/Automations` | create it if missing |

`npx --yes bun` fetches Bun when it is not installed; no global Bun is required.

## 1. Inspect (read-only)

```sh
git -C plugins/scheduled status --porcelain
```

Expected: clean. Read the config for an existing `scheduled` entry, for the
host's `automations` setting, and for an existing `directory` option. Ask the
owner which directory should hold task chats if `~/Automations` does not suit
them; that is a path choice, not a credential.

## 2. Dry run (no writes)

Follow [Check existing automations before enabling them](#check-existing-automations-before-enabling-them)
before changing the scheduler setting. The example below is for a 2.4.3 host,
where `automations` is the top-level key; leave it alone if already enabled.

1. Show the owner the proposed configuration. The engine must be on to use the
   plugin, but change the flag only if needed and safe. Use the directory the
   owner chose:

   ```jsonc
   {
     "plugins": [
       { "package": "./plugins/scheduled", "options": { "directory": "~/Automations" } }
     ],
     "automations": true
   }
   ```

   `~`, `%VAR%`, `$VAR` and `${VAR}` are expanded by the plugin's server half.
   Keep any unrelated `experimental` keys.

2. Back up the config:
   `cp ~/.config/opencode/opencode.jsonc ~/.config/opencode/opencode.jsonc.bak`
   (Windows: `Copy-Item`).

3. Install and type-check without loading the plugin:

   ```sh
   cd plugins/scheduled
   npx --yes bun install --frozen-lockfile
   npx --yes bun run typecheck
   ```

Expected: the lockfile is unchanged and the type check exits 0.

## 3. Apply

```sh
npx --yes bun run build
```

Merge the entry and the `automations: true` key, create the directory, then
reload:

```powershell
& "$env:LOCALAPPDATA\Programs\ai.opencode.desktop\resources\opencode-cli.exe" reload
```

The owner then registers the directory as a project: **Settings → Projects → Add
project**. The plugin names the project **Automations** when it creates sessions.

## 4. Verify

```sh
npx --yes bun run build
npx --yes bun test
npx --yes bun run typecheck
```

Expected: all three exit 0. `dist/gui-experimental.cjs` is rebuilt by the first
command.

In the running app:

- **Automations** appears in the chat header, the command palette (`Ctrl+Shift+S`)
  and the panel menu.
- With the owner's approval, create a test one-shot task far in the future and
  check that it appears and its own chat opens. Delete it before it is due; do
  not run it for this setup check.

## 5. Roll back

1. Restore the config from the backup and reload.
2. Optionally delete `dist/gui-experimental.cjs` and `node_modules`.

Existing tasks are native automations, not plugin data: removing the plugin
leaves them on the host. Pause or delete a task before removing the plugin
only with the owner's approval.

## What this does not do

- It does not run its own scheduler; every job is a native automation.
- It does not create the Automations directory or register it as a project.
- It does not enable Swarm. Cross-node targets appear only when Swarm is active.
- It does not prove every panel interaction in the packaged app; the README's
  Limits section names the three interactions not yet exercised there.
