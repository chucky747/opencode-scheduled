---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"scheduled-spinner-only-while-running","title":"Scheduled spins only while a task is actually running","tags":["scheduled","desktop","status","spinner"],"kind":"decision","updated":"2026-11-28","verified":"2026-11-28","sources":["src/gui.tsx","tests/gui_harness.test.mjs"]}
---

# Scheduled spins only while a task is actually running

## Decision

- The Scheduled header button and the panel's list header show a spinner only
  while a task is actively running. Nothing else may make them spin.
- "Running" means the task's chat is busy with a turn that the task's own run
  started: the automation firing (`lastRunAt`) or a **Run task** press in this
  window. The chat being busy for any other reason does not count. For example,
  someone working in an existing chat that a task was added to does not count.
- A chat counts as busy with the run only if there has been no idle since the run,
  and the busy period began no later than 15 s after the run (`RUN_START_SLACK_MS`
  in `createMonitor`). A run that finished before a new user turn does not spin.
- A task that is due but has not started is still named in the panel
  ("<task> is due") without a spinner. A late or disabled engine must never
  leave a spinner running.
- The task screen's **Run task** button keeps its own busy state, because the
  host cannot start a prompt while its chat is busy for any reason.

The regression tests are in `tests/gui_harness.test.mjs` under "Scheduled spinner only
while a task runs". Four of the five fail on the previous bundle.
