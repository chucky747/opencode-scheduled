---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"scheduled-panel-scoped-default","title":"Scheduled panel opens scoped to the current chat","tags":["scheduled","desktop","panel","scope"],"kind":"decision","updated":"2026-11-28","verified":"2026-11-28","sources":["src/gui.tsx","README.md","tests/gui_harness.test.mjs"]}
---

# Scheduled panel opens scoped to the current chat

## Decision

- The docked panel's **This session** switch starts on each time the panel mounts;
  the choice is not persisted. The panel opens listing only the tasks that belong
  to the chat it is docked in, and the All/Active/Paused/Done counts and the search
  apply inside that scope.
- Turning the switch off shows every task from every connected server. A chat with
  no tasks of its own opens on the "No tasks for this session" empty state, whose
  **New task** button opens the create form.
- Deliberate consequence: `startCreate` preselects **This session** when the switch
  is on, so a task created from the panel starts by targeting the current chat.
  `/schedule` in a chat preselected that already, and edit and duplicate keep their
  own target rules.
- The manager dialog fallback, used when no session is open, has no scope switch
  and always lists every task.

The regression tests are in `tests/gui_harness.test.mjs` under "Scheduled panel
opens scoped to this session". Final verification on these files: typecheck exit 0,
`npx --yes bun test` 67 pass / 0 fail before and after the rebuild, build exit 0,
`node --check` exit 0, `dist/gui-experimental.cjs` SHA-256
8DC52A0F53DAE7926C88E1698909E9F109224C7BC62CD91F1273ABA4D3B85C28.
