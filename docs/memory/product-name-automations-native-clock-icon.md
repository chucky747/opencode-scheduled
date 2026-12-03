---
{"version":1,"owner":"opencode-memory","scope":"repo","id":"product-name-automations-native-clock-icon","title":"Product name Automations uses the native clock icon","tags":["scheduled","automations","naming","icon","desktop"],"kind":"decision","updated":"2026-12-01","verified":"2026-12-01","sources":["src/gui.tsx","package.json","README.md"],"origin":"user-instruction","review":{"basis":"user-instruction","reference":"Owner request 2026-12-01: rename Scheduled to Automations and use the same icon as automations in the sidebar","reviewedAt":"2026-12-01"},"claims":[{"id":"product-name-automations","type":"decision","status":"active","evidence":["src/gui.tsx","README.md"],"review":{"basis":"user-instruction","reference":"Owner request 2026-12-01","reviewedAt":"2026-12-01"}},{"id":"native-clock-icon","type":"decision","status":"active","evidence":["src/gui.tsx"],"review":{"basis":"user-instruction","reference":"Owner request 2026-12-01; native Automations entry in Desktop 2.4.3 uses icon name clock","reviewedAt":"2026-12-01"}},{"id":"internal-ids-unchanged","type":"decision","status":"active","evidence":["package.json","src/gui.tsx"],"review":{"basis":"user-instruction","reference":"Owner request 2026-12-01; keep package/repo id and configured directory","reviewedAt":"2026-12-01"}}]}
---

# Product name Automations uses the native clock icon

The plugin presents as **Automations** everywhere the user sees it: panel tab,
mobile view, session panel menu, command palette, header button, dialogs,
toasts, empty states, and the created project name. It uses the `clock` icon
from the Desktop 2.4.3 icon catalog, the same icon as the app's native
Automations sidebar entry.

Internal ids stay stable: the package and repository remain
`opencode-scheduled`, the RPC id and helper names are unchanged, the
`/schedule` command remains, and the configured task directory is not moved.
This keeps existing tasks and config working.

The build targets `@opencode/plugin` and `@opencode/client` 2.4.3; 2.3.2 did
not include the `clock` icon name.

Evidence: `src/gui.tsx` (labels and icons), `package.json` (2.4.3),
README and setup.
