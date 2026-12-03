---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"scheduled-header-manager","title":"Scheduled header always opens the manager","tags":["scheduled","desktop","navigation"],"kind":"decision","updated":"2026-11-28","verified":"2026-11-28","sources":["README.md","src/gui.tsx","tests/gui_harness.test.mjs"]}
---

# Scheduled header always opens the manager

The chat-header **Scheduled** button opens the manager for that chat even
when no scheduled task belongs to it. The click must not branch on task
count, wait for the first automation fetch, or route to a destination chat.
The panel menu item (`session.panel`) and the **Scheduled** command are the
other manager entry points.

Direct navigation to linked scheduled chats is a separate palette command,
**Open scheduled chats for this session**. Its no-match hint and one/many
branches must not take over the header button.
