export type RunHistoryEntry = {
  run: number
  at: number
  outcome: string
  output?: string
  sessionID?: string
  prompt?: string
}

type Message = {
  type: string
  text?: string
  time?: { created?: number }
}

const matchWindow = 15_000
export const hasRunDestination = (entry: RunHistoryEntry) =>
  !!entry.sessionID && !!entry.prompt?.trim() && (entry.outcome === "fired" || entry.outcome === "late")

// The 2.4.3 automation API exposes a run time and delivery outcome, not a
// message ID. Only preview an unambiguous prompt near that delivery; never
// show an entire shared destination or an older run with no saved destination.
export function messagesForRun<T extends Message>(
  messages: readonly T[],
  entry: RunHistoryEntry,
  history: readonly RunHistoryEntry[] = [],
): T[] {
  if (!hasRunDestination(entry)) return []
  const prompt = entry.prompt!.trim()
  const matches = messages.flatMap((message, index) =>
    message.type === "user" && message.text?.trim() === prompt &&
    typeof message.time?.created === "number" && Math.abs(message.time.created - entry.at) <= matchWindow
      ? [index] : [],
  )
  if (matches.length !== 1) return []
  const start = matches[0]
  const created = messages[start].time!.created!
  if (history.some(other => other.run !== entry.run && hasRunDestination(other) &&
    other.sessionID === entry.sessionID && other.prompt?.trim() === prompt &&
    Math.abs(created - other.at) <= matchWindow)) return []
  const end = messages.findIndex((message, index) => index > start && message.type === "user")
  return messages.slice(start, end === -1 ? undefined : end)
    .filter(message => message.type === "user" || message.type === "assistant")
}
