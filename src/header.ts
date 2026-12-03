// Pure helpers for the chats a scheduled task points at. The header button, the
// "This session" scope and the tests share one definition of "tied to a chat".

export type ChatAction = {
  type: string
  to?: { session?: string; subagent?: string }
}

export type ChatRow = {
  server: string
  sessionID?: string
  action: ChatAction
  lastOutput?: string
}

export type SessionLike = { id: string; server: { id: string } }

export type Recency = { lastRunAt?: number; time: { updated: number } }

// The chat a task runs in: the explicit target, the last child session for a
// subagent target, else the automation's own session.
export function targetSessionID(row: ChatRow): string | undefined {
  if (row.action.type !== "prompt") return row.sessionID
  if (row.action.to?.session) return row.action.to.session
  if (row.action.to?.subagent) {
    // A child run's chat id carries the automation id (`ses_aut_…_1`), so underscores
    // are part of the id; stop only at non-id characters.
    const match = row.lastOutput?.match(/ses_[A-Za-z0-9_]+/)
    return match?.[0]
  }
  return row.sessionID
}

export function belongsToSession(row: ChatRow, session: SessionLike) {
  if (row.server !== session.server.id) return false
  return targetSessionID(row) === session.id || row.sessionID === session.id
}

// Most recently run first; a task that never ran sorts after one that did, and
// the automation's update time breaks ties.
export function sortChatsByRecency<T extends Recency>(rows: readonly T[]): T[] {
  return [...rows].sort(
    (a, b) => (b.lastRunAt ?? 0) - (a.lastRunAt ?? 0) || b.time.updated - a.time.updated,
  )
}

/** The scheduled chats tied to a session, most recently run first. */
export function scheduledChatsFor<T extends ChatRow & Recency>(
  rows: readonly T[],
  session: SessionLike,
): T[] {
  return sortChatsByRecency(rows.filter((row) => belongsToSession(row, session)))
}
