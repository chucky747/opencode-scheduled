import { describe, expect, test } from "bun:test"
import {
  belongsToSession,
  scheduledChatsFor,
  sortChatsByRecency,
  targetSessionID,
  type ChatRow,
} from "./header"

type TestRow = ChatRow & {
  key: string
  name: string
  lastRunAt?: number
  time: { updated: number }
}

function row(overrides: Partial<TestRow> & { key: string }): TestRow {
  return {
    name: overrides.key,
    server: "sidecar",
    action: { type: "prompt", to: { session: "ses_own" } },
    time: { updated: 0 },
    ...overrides,
  }
}

const session = { id: "ses_this", server: { id: "sidecar" } }

describe("targetSessionID", () => {
  test("uses the prompt's explicit target chat", () => {
    expect(targetSessionID(row({ key: "a", action: { type: "prompt", to: { session: "ses_b" } } }))).toBe("ses_b")
  })

  test("uses the last child session for a subagent target", () => {
    const child = row({
      key: "a",
      sessionID: "ses_this",
      action: { type: "prompt", to: { subagent: "explore" } },
      lastOutput: "child session ses_abc123 finished",
    })
    expect(targetSessionID(child)).toBe("ses_abc123")
  })

  test("keeps the underscores in an engine run chat id", () => {
    const child = row({
      key: "a",
      sessionID: "ses_this",
      action: { type: "prompt", to: { subagent: "general" } },
      lastOutput: "Delivered in ses_aut_abc123_4",
    })
    expect(targetSessionID(child)).toBe("ses_aut_abc123_4")
  })

  test("has no chat yet for a subagent target before the first child runs", () => {
    const parent = row({
      key: "a",
      sessionID: "ses_this",
      action: { type: "prompt", to: { subagent: "explore" } },
    })
    expect(targetSessionID(parent)).toBeUndefined()
  })

  test("uses the automation's own session for a code action", () => {
    expect(targetSessionID(row({ key: "a", sessionID: "ses_code", action: { type: "code" } }))).toBe("ses_code")
  })
})

describe("belongsToSession", () => {
  test("matches on the server and the target chat", () => {
    expect(belongsToSession(row({ key: "a", action: { type: "prompt", to: { session: "ses_this" } } }), session)).toBe(true)
  })

  test("matches a task added to this chat", () => {
    expect(belongsToSession(row({ key: "a", sessionID: "ses_this" }), session)).toBe(true)
  })

  test("rejects another chat's task", () => {
    expect(belongsToSession(row({ key: "a", sessionID: "ses_other" }), session)).toBe(false)
  })

  test("rejects the same chat id on another server", () => {
    const other = row({ key: "a", server: "remote", action: { type: "prompt", to: { session: "ses_this" } } })
    expect(belongsToSession(other, session)).toBe(false)
  })
})

describe("sortChatsByRecency", () => {
  test("lists run tasks newest first and never-run tasks last", () => {
    const rows = [
      row({ key: "never", time: { updated: 99 } }),
      row({ key: "old", lastRunAt: 10, time: { updated: 10 } }),
      row({ key: "new", lastRunAt: 20, time: { updated: 20 } }),
    ]
    expect(sortChatsByRecency(rows).map((item) => item.key)).toEqual(["new", "old", "never"])
  })

  test("breaks equal run times by the automation's update time", () => {
    const rows = [
      row({ key: "older", lastRunAt: 10, time: { updated: 10 } }),
      row({ key: "newer", lastRunAt: 10, time: { updated: 20 } }),
    ]
    expect(sortChatsByRecency(rows).map((item) => item.key)).toEqual(["newer", "older"])
  })
})

describe("scheduledChatsFor", () => {
  test("keeps only this session's chats, most recent first", () => {
    const rows = [
      row({ key: "mine-old", action: { type: "prompt", to: { session: "ses_this" } }, lastRunAt: 10 }),
      row({ key: "other", action: { type: "prompt", to: { session: "ses_other" } }, lastRunAt: 30 }),
      row({ key: "mine-new", sessionID: "ses_this", lastRunAt: 20 }),
    ]
    expect(scheduledChatsFor(rows, session).map((item) => item.key)).toEqual(["mine-new", "mine-old"])
  })

  test("returns an empty list when nothing runs in this chat", () => {
    expect(scheduledChatsFor([row({ key: "other", sessionID: "ses_other" })], session)).toEqual([])
  })
})
