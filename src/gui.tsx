import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { Command, MenuItem, Panel, Plugin, Slot, Store } from "@opencode/plugin/gui"
import { Schema } from "effect"
import type { AutomationInfo } from "@opencode/client/promise"
import { belongsToSession, scheduledChatsFor, targetSessionID } from "./header"
import { ScheduledRpc } from "./rpc"
import { hasRunDestination, messagesForRun, type RunHistoryEntry as HistoryEntry } from "./run-chat"
import { nodeBlockedReason, useSwarm } from "./swarm-contract"

type DialogHandle = { close(): void }

type Outcome = NonNullable<AutomationInfo["lastOutcome"]>
type Row = AutomationInfo & {
  server: string
  serverLabel: string
  key: string
  multiServer: boolean
}

type StoredState = {
  seen: Record<string, number>
  history: Record<string, HistoryEntry[]>
  owned: Record<string, string>
}

type DockedSession = { id: string; server: { id: string } }

type Filter = "all" | "active" | "paused" | "done"
type FormMode = "new" | "current" | "other" | "child"
type ScheduleMode = "once" | "every" | "cron"
type EveryUnit = "minutes" | "hours" | "days"
type TaskModelOption = { value: string; label: string; id: string; providerID: string; variant?: string }

let scheduledDirectory = ""

function normalizeDirectory(value: string) {
  return value.replace(/\\/g, "/").replace(/\/+$/, "")
}

function setScheduledDirectory(value: string) {
  scheduledDirectory = normalizeDirectory(value.trim())
}

const absoluteDirectory = /^(?:[A-Za-z]:[\\/]|[\\/])/
let directoryExpansionWarned = false

// The renderer has no `os.homedir()`, so portable values such as `~/Scheduled`
// or `%USERPROFILE%\Scheduled` are expanded by the plugin's server half.
function configureScheduledDirectory(ctx: any, value: string) {
  const raw = value.trim()
  setScheduledDirectory(raw)
  if (!raw || (absoluteDirectory.test(raw) && !/[~%$]/.test(raw))) return
  void ctx.client
    .rpc(ScheduledRpc)
    .expandPath({ path: raw })
    .then((result: unknown) => {
      if (ctx.signal?.aborted) return
      const expanded = (result as { path?: unknown } | undefined)?.path
      if (typeof expanded === "string" && expanded) setScheduledDirectory(expanded)
    })
    .catch((error: unknown) => {
      if (directoryExpansionWarned) return
      directoryExpansionWarned = true
      console.warn("[scheduled] could not expand the directory option; using it as written", error)
    })
}

function getScheduledDirectory() {
  return scheduledDirectory
}

function isScheduledDirectory(directory: string) {
  return (
    !!scheduledDirectory &&
    normalizeDirectory(directory).toLowerCase() === scheduledDirectory.toLowerCase()
  )
}

const definition = Plugin.define({
  stores: {
    state: Store.global(
      Schema.Struct({ seen: Schema.String, history: Schema.String, owned: Schema.String }),
      {
        seen: "{}",
        history: "{}",
        owned: "{}",
      },
    ),
  },
})

const text = "var(--v2-text-text-base, #e8e8e8)"
const muted = "var(--v2-text-text-muted, #a0a0a0)"
const faint = "var(--v2-text-text-faint, #7a7a7a)"
const border = "var(--v2-border-border-base, #3a3a3a)"
const focus = "var(--v2-border-border-focus, #4c8dff)"
const hover = "var(--v2-overlay-simple-overlay-hover, rgba(255,255,255,0.06))"
const panel = "var(--v2-background-bg-layer-01, #222)"
const panel2 = "var(--v2-background-bg-layer-02, #2a2a2a)"
const base = "var(--v2-background-bg-base, #181818)"
const success = "var(--v2-state-fg-success, #6fcf97)"
const warning = "var(--v2-state-fg-warning, #f2c94c)"
const danger = "var(--v2-state-fg-danger, #eb5757)"

const styleSheet = `
.sched-row { transition: background-color 90ms ease-out; }
.sched-row:hover:not([data-selected="true"]) { background-color: ${hover}; }
.sched-row:focus-visible { outline: 2px solid ${focus}; outline-offset: -2px; }
.sched-tab:hover:not([data-active="true"]) { color: ${text}; }
.sched-tab:focus-visible { outline: 2px solid ${focus}; outline-offset: -2px; border-radius: 4px; }
.sched-input { outline: 1px solid transparent; outline-offset: -1px; }
.sched-input:focus, .sched-input:focus-visible { outline-color: ${focus}; }
.sched-input::placeholder { color: ${faint}; }
.sched-code { border-radius: var(--radius-md, 6px); overflow: auto; }
.sched-code, .sched-code * { margin-block: 0 !important; }
.sched-code pre, .sched-code code { white-space: pre-wrap !important; overflow-wrap: anywhere !important; word-break: break-word; }
.sched-prompt-resize:hover, .sched-prompt-resize:focus-visible { color: ${text}; background: ${hover}; }
.sched-prompt-resize:focus-visible { outline: 2px solid ${focus}; outline-offset: -2px; }
.sched-field { width: 100%; }
`

function Styles() {
  return <style>{styleSheet}</style>
}

const inputStyle = {
  width: "100%",
  "box-sizing": "border-box",
  background: base,
  color: text,
  border: 0,
  "border-radius": "var(--radius-md, 6px)",
  "box-shadow": `var(--v2-elevation-input, 0 0 0 0.5px ${border})`,
  padding: "6px 8px",
  "font-size": "13px",
  "font-weight": 440,
  "line-height": "16px",
  "font-family": "inherit",
  "min-height": "28px",
} as const

function readState(ctx: any): StoredState {
  try {
    const value = ctx.stores.state.value as { seen?: string; history?: string; owned?: string }
    const seen = JSON.parse(value.seen || "{}")
    const history = JSON.parse(value.history || "{}")
    const owned = JSON.parse(value.owned || "{}")
    return {
      seen: seen && typeof seen === "object" ? seen : {},
      history: history && typeof history === "object" ? history : {},
      owned: owned && typeof owned === "object" ? owned : {},
    }
  } catch {
    return { seen: {}, history: {}, owned: {} }
  }
}

function writeState(ctx: any, next: StoredState) {
  ctx.stores.state.update((draft: { seen: string; history: string; owned: string }) => {
    draft.seen = JSON.stringify(next.seen)
    draft.history = JSON.stringify(next.history)
    draft.owned = JSON.stringify(next.owned)
  })
}

function relative(ms?: number) {
  if (!ms) return "—"
  const delta = ms - Date.now()
  const abs = Math.abs(delta)
  const unit = abs < 60_000 ? "s" : abs < 3_600_000 ? "m" : abs < 86_400_000 ? "h" : "d"
  const value =
    unit === "s"
      ? Math.round(abs / 1_000)
      : unit === "m"
        ? Math.round(abs / 60_000)
        : unit === "h"
          ? Math.round(abs / 3_600_000)
          : Math.round(abs / 86_400_000)
  const rounded = Math.max(1, value)
  return delta >= 0 ? `in ${rounded}${unit}` : `${rounded}${unit} ago`
}

function deriveName(prompt: string) {
  const line = prompt
    .split(/\r?\n/)
    .map((item) => item.replace(/^[#>*\-\s]+/, "").trim())
    .find(Boolean)
  if (!line) return ""
  const clean = line.replace(/\s+/g, " ").replace(/[.。]+$/, "")
  return clean.length > 64 ? `${clean.slice(0, 63).trimEnd()}…` : clean
}

function dateTime(ms?: number) {
  if (!ms) return "—"
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(ms))
}

function outcomeLabel(outcome?: string) {
  if (!outcome) return "—"
  return outcome.charAt(0).toUpperCase() + outcome.slice(1)
}

function statusLabel(row: Row) {
  if (row.status === "paused" && row.lastOutcome === "failed") return "Paused after failure"
  if (row.status === "done" && row.lastOutcome === "expired") return "Expired"
  return row.status.charAt(0).toUpperCase() + row.status.slice(1)
}

function statusColor(row: Row) {
  if (row.status === "active") return success
  if (row.status === "paused") return row.lastOutcome === "failed" ? danger : warning
  return faint
}

// One muted line for the header picker: status and the task's last run.
function chatStatusLine(row: Row) {
  const last = row.lastRunAt ? `${dateTime(row.lastRunAt)} · ${relative(row.lastRunAt)}` : "Never run"
  return `${statusLabel(row)} · Last run ${last}`
}

function cadence(row: Row) {
  const trigger = row.trigger
  if (trigger.type === "at") return `Once · ${dateTime(new Date(trigger.at).getTime())}`
  if (trigger.type === "every") return `Every ${trigger.every}`
  if (trigger.type === "cron") {
    const known: Record<string, string> = {
      "0 9 * * *": "Daily at 09:00",
      "0 9 * * 1-5": "Weekdays at 09:00",
      "0 9 * * 1": "Mondays at 09:00",
      "0 * * * *": "Hourly",
    }
    return known[trigger.cron] ?? `Cron ${trigger.cron}`
  }
  return `On ${trigger.server}/${trigger.event}`
}

type ChatModel = { providerID: string; id: string; variant?: string }
type ChatInfo = { title?: string; model?: ChatModel }

// Task chats the app has not loaded into its session store yet, keyed `${server}\0${id}`.
const [fetchedChats, setFetchedChats] = createSignal<Record<string, ChatInfo>>({})
const chatRequests = new Set<string>()

// A task chat's title and model: from the app's session store when loaded, else from one server read.
function chatInfo(ctx: any, server: string, id: string): ChatInfo | undefined {
  const info = ctx.servers.get(server)?.data?.session?.get?.(id)
  return info ?? fetchedChats()[`${server}\0${id}`]
}

function chatTitle(ctx: any, server: string, id: string) {
  return chatInfo(ctx, server, id)?.title || "Untitled chat"
}

// The session store only holds chats the app has opened, so ask the server once for the rest.
function fetchMissingChats(ctx: any, rows: Row[]) {
  for (const row of rows) {
    const id = targetSessionID(row)
    if (!id) continue
    const key = `${row.server}\0${id}`
    if (chatRequests.has(key) || chatInfo(ctx, row.server, id)) continue
    const server = ctx.servers.get(row.server)
    if (!server) continue
    chatRequests.add(key)
    void server.client.session
      .get({ sessionID: id })
      .then((result: (ChatInfo & { data?: ChatInfo }) | undefined) => {
        const info = result?.data ?? result
        if (info) setFetchedChats((current) => ({ ...current, [key]: { title: info.title, model: info.model } }))
      })
      // A chat that cannot be read (deleted, or on a server that dropped) keeps the fallback label.
      .catch(() => undefined)
  }
}

function openTaskChat(ctx: any, row: Row) {
  const id = targetSessionID(row)
  if (!id) return false
  ctx.tabs.open({ server: row.server, id }, { focus: true })
  return true
}

function latestRun(row: Row): HistoryEntry | undefined {
  if (!row.lastRunAt || row.runCount < 1) return undefined
  return {
    run: row.runCount,
    at: row.lastRunAt,
    outcome: row.lastOutcome ?? "unknown",
    output: row.lastOutput,
    sessionID: row.action.type === "prompt" ? targetSessionID(row) : undefined,
    prompt: row.action.type === "prompt" ? row.action.prompt : undefined,
  }
}

const inThisChat = "In this chat"

function targetsChat(row: Row, session?: DockedSession) {
  // The automation's own session is not necessarily where the prompt runs.
  // A child target changes each run; its last child is only a preview.
  return !!session && row.server === session.server.id &&
    row.action.type === "prompt" && !row.action.to?.subagent &&
    targetSessionID(row) === session.id
}

function destination(ctx: any, row: Row) {
  if (row.action.type !== "prompt") return "Code action"
  if (row.action.to?.subagent) return `New child each run (${row.action.to.subagent})`
  const target = targetSessionID(row)
  if (!target) return "No chat target"
  const kind = target === row.sessionID && isScheduledDirectory(row.directory) ? "Automations project" : "Chat"
  return `${kind} · ${chatTitle(ctx, row.server, target)}`
}

function listDestination(ctx: any, row: Row) {
  const label = destination(ctx, row)
  const prefix = "Automations project · "
  if (isScheduledDirectory(row.directory) && label.startsWith(prefix)) {
    const chat = label.slice(prefix.length)
    return chat === row.name ? "Automations project" : chat
  }
  return label
}

function errorMessage(error: unknown) {
  if (error instanceof Error) return error.message
  return String(error)
}

// How long after a run fires its chat may become busy, and the clock tolerance
// between this window's time and the server's for a Run task press.
const RUN_START_SLACK_MS = 15_000
const RUN_CLOCK_SLACK_MS = 2_000

// A `{ subagent }` task's chat is created per run by the engine, which derives its
// id from the automation id and run number and marks those chats with the
// `ses_aut_` prefix (Automation.runSessionID / isRunSession in @opencode/schema
// 2.4.3). The GUI bundle may not import @opencode/schema, so the rule is repeated
// here; `docs/ARCHITECTURE.md` records where it comes from.
const RUN_SESSION_PREFIX = "ses_aut_"

function runSessionID(automationID: string, run: number) {
  return `ses_${automationID}_${run}`
}

function isRunSessionID(sessionID: string) {
  return sessionID.startsWith(RUN_SESSION_PREFIX)
}

// The chat a task's current run writes to: the next run's child chat for a
// subagent task, else the task's own target.
function currentRunChatID(row: Row) {
  if (row.action.type === "prompt" && row.action.to?.subagent) {
    return runSessionID(row.id, row.runCount + 1)
  }
  return targetSessionID(row)
}


function createMonitor(ctx: any) {
  const [rows, setRows] = createSignal<Row[]>([])
  const [loading, setLoading] = createSignal(true)
  const [error, setError] = createSignal<string | undefined>()
  const [unread, setUnread] = createSignal(0)
  const [running, setRunning] = createSignal(false)
  const [now, setNow] = createSignal(Date.now())
  let timer: ReturnType<typeof setInterval> | undefined
  let runTimer: ReturnType<typeof setInterval> | undefined
  let inflight = false

  const load = async () => {
    if (inflight) return
    inflight = true
    try {
      const servers = ctx.servers
        .list()
        .map((id: string) => ctx.servers.get(id))
        .filter((server: any) => server?.connected)

      if (servers.length === 0) {
        setError("No connected OpenCode server.")
        setLoading(false)
        return
      }

      const startedAt = Date.now()
      const settled = await Promise.allSettled(
        servers.map(async (server: any) => ({
          server,
          list: (await server.client.experimental.automation.list()) as AutomationInfo[],
        })),
      )

      const next: Row[] = []
      const failures: string[] = []
      const loadedServers = new Set<string>()
      for (const result of settled) {
        if (result.status === "rejected") {
          failures.push(errorMessage(result.reason))
          continue
        }
        const { server, list } = result.value
        loadedServers.add(server.id)
        for (const row of list) {
          next.push({
            ...row,
            server: server.id,
            serverLabel: server.name || server.id,
            key: `${server.id}\0${row.id}`,
            multiServer: servers.length > 1,
          })
        }
      }

      next.sort((a, b) => {
        const rank = { active: 0, paused: 1, done: 2 } as Record<string, number>
        return (
          (rank[a.status] ?? 9) - (rank[b.status] ?? 9) ||
          (a.nextDueAt ?? Number.MAX_SAFE_INTEGER) - (b.nextDueAt ?? Number.MAX_SAFE_INTEGER) ||
          b.time.updated - a.time.updated
        )
      })

      const state = readState(ctx)
      const history = { ...state.history }
      const owned = { ...state.owned }
      let changed = false
      const newRuns: Array<{ row: Row; entry: HistoryEntry }> = []

      for (const row of next) {
        const previous = state.seen[row.id]
        if (previous === undefined) {
          state.seen[row.id] = row.lastRunAt ?? 0
          changed = true
        }
        const entry = latestRun(row)
        if (entry) {
          const list = history[row.key] ?? (row.multiServer ? [] : history[row.id] ?? [])
          const previousRun = list.find((item) => item.run === entry.run)
          if (!previousRun || previousRun.at !== entry.at) {
            history[row.key] = [entry, ...list.filter(item => item.run !== entry.run)].slice(0, 20)
            changed = true
            if (previous !== undefined) newRuns.push({ row, entry })
          }
        }
      }

      for (const key of Object.keys(owned)) {
        const separator = key.indexOf("\0")
        if (separator < 0) {
          delete owned[key]
          changed = true
          continue
        }
        if (!loadedServers.has(key.slice(0, separator))) continue
        // A list request that started before the task was created cannot know about it yet.
        if ((ownedMarkedAt.get(key) ?? 0) >= startedAt) continue
        if (!next.some((row) => row.key === key)) {
          delete owned[key]
          changed = true
        }
      }

      if (changed) writeState(ctx, { seen: state.seen, history, owned })

      setRows(next)
      fetchMissingChats(ctx, next)
      setLoading(false)
      setError(failures.length && next.length === 0 ? failures[0] : undefined)
      setUnread(
        next.filter((row) => row.lastRunAt && row.lastRunAt > (state.seen[row.id] ?? 0)).length,
      )
      refreshRunning()

      for (const { row, entry } of newRuns) {
        const target = targetSessionID(row)
        void ctx.attention?.notify?.({
          title: row.name,
          message: `${outcomeLabel(entry.outcome)} · ${relative(entry.at)}`,
          variant: row.lastOutcome === "failed" ? "error" : "default",
          session: target ? { server: row.server, id: target } : undefined,
          id: `${row.id}:${entry.run}`,
        })
      }
    } catch (cause) {
      setError(errorMessage(cause))
    } finally {
      inflight = false
      setLoading(false)
    }
  }

  const markSeen = (keys?: string[]) => {
    const state = readState(ctx)
    let changed = false
    for (const row of rows()) {
      if (keys && !keys.includes(row.key)) continue
      const value = row.lastRunAt ?? 0
      if ((state.seen[row.id] ?? 0) < value) {
        state.seen[row.id] = value
        changed = true
      }
    }
    if (changed) {
      writeState(ctx, state)
      setUnread(rows().filter((row) => row.lastRunAt && row.lastRunAt > (state.seen[row.id] ?? 0)).length)
    }
  }

  const ownedMarkedAt = new Map<string, number>()
  const markOwned = (key: string, sessionID: string) => {
    const state = readState(ctx)
    state.owned[key] = sessionID
    ownedMarkedAt.set(key, Date.now())
    writeState(ctx, state)
  }

  // A task may delete only the chat it recorded creating. A same-titled chat in
  // the configured project folder is not evidence: the folder and a name are not
  // an ownership record, and a name collision there is easy.
  const ownsChat = (row: Row) => {
    const target = targetSessionID(row)
    return !!target && readState(ctx).owned[row.key] === target
  }

  // Run task presses in this window, keyed by row, so a manual run counts too.
  const [started, setStarted] = createSignal<Record<string, number>>({})
  const markStarted = (key: string) => {
    setStarted((current) => ({ ...current, [key]: Date.now() }))
    // The chat goes busy a moment after the prompt is sent; the 5 s tick picks it up.
  }

  // Whether a task is running, from the engine's own run status when the host has
  // it: `data.session.status` is fed by session.execution events and a connect-time
  // refresh of the server's active list, so it covers chats this window never
  // opened. A child run chat belongs to one run, so its status needs no attribution;
  // a shared chat can be busy with the user's own turn, so it stays "running" only
  // when the busy period began with the task's own run. Without either an engine
  // status or synced busy times, a recent run start is reported as unknown, never
  // as idle.
  type Runtime = "running" | "idle" | "unknown"
  const sessionRuntime = (row: Row): Runtime => {
    const child = row.action.type === "prompt" && !!row.action.to?.subagent
    const runID = currentRunChatID(row)
    if (!runID) return "idle"
    // The engine increments runCount after a run, so the in-flight run is the next
    // one; checking both numbers tolerates the other ordering.
    const ids = child
      ? [runSessionID(row.id, row.runCount + 1), runSessionID(row.id, row.runCount)]
      : [runID]
    const data = ctx.servers.get(row.server)?.data?.session
    const statusOf = (id: string): string | undefined =>
      typeof data?.status === "function" ? data.status(id) : undefined
    const statuses = ids.map(statusOf)
    const status = statuses.includes("running")
      ? "running"
      : statuses.every((value) => value === "idle")
        ? "idle"
        : undefined
    const info = data?.get?.(targetSessionID(row) ?? runID)
    const busy = info?.time?.busy
    const idle = info?.time?.idle
    const starts = [row.lastRunAt, started()[row.key]].filter(
      (at): at is number => typeof at === "number" && at > 0,
    )
    const ownTurn = () => {
      if (typeof busy !== "number") return false
      if (typeof idle === "number" && idle >= busy) return false
      return starts.some(
        (at) =>
          // No idle between the run and now: the current busy period is that run's.
          (typeof idle !== "number" || at + RUN_CLOCK_SLACK_MS >= idle) &&
          // The busy period began with (or before, when queued behind) the run.
          busy <= at + RUN_START_SLACK_MS,
      )
    }
    if (status === "idle") return "idle"
    if (status === "running") {
      if (child) return "running"
      if (typeof busy === "number") return ownTurn() ? "running" : "idle"
      return "unknown"
    }
    if (typeof busy === "number") return ownTurn() ? "running" : "idle"
    return starts.some((at) => Date.now() - at <= RUN_START_SLACK_MS) ? "unknown" : "idle"
  }

  const runningRows = () => rows().filter((row) => sessionRuntime(row) === "running")
  const unknownRows = () => rows().filter((row) => sessionRuntime(row) === "unknown")
  const dueRows = () =>
    rows().filter(
      (row) => row.status === "active" && row.nextDueAt !== undefined && row.nextDueAt <= now(),
    )

  const activity = () =>
    runningRows().length > 0 || unknownRows().length > 0 || dueRows().length > 0

  const runningLabel = () => {
    const active = runningRows()
    if (active.length === 1) return `${active[0].name} is running`
    if (active.length > 1) return `${active.length} automations are running`
    const due = dueRows()
    if (due.length === 1) return `${due[0].name} is due`
    if (due.length > 1) return `${due.length} automations are due`
    const unknown = unknownRows()
    if (unknown.length === 1) return `${unknown[0].name}: run status unknown`
    if (unknown.length > 1) return `${unknown.length} automations: run status unknown`
    return ""
  }

  const refreshRunning = () => {
    setNow(Date.now())
    setRunning(runningRows().length > 0)
  }

  const history = (row: Row) => {
    const records = readState(ctx).history
    return records[row.key] ?? (row.multiServer ? [] : records[row.id] ?? [])
  }
  const seenAt = (id: string) => readState(ctx).seen[id] ?? 0

  onMount(() => {
    void load()
    timer = setInterval(() => void load(), 10_000)
    // Due-state only needs coarse polling; a 1 s tick woke the renderer forever.
    runTimer = setInterval(refreshRunning, 5_000)
  })
  onCleanup(() => {
    if (timer) clearInterval(timer)
    if (runTimer) clearInterval(runTimer)
  })

  return { rows, loading, error, unread, running, runningRows, unknownRows, dueRows, activity, runningLabel, refresh: load, markSeen, markOwned, markStarted, ownsChat, history, seenAt }
}

type Monitor = ReturnType<typeof createMonitor>

function Dot(props: { color: string; size?: number }) {
  return (
    <span
      style={{
        display: "inline-block",
        width: `${props.size ?? 8}px`,
        height: `${props.size ?? 8}px`,
        "border-radius": "50%",
        background: props.color,
        "flex-shrink": 0,
      }}
    />
  )
}

type Tab = { id: string; label: string; count?: number }

function TabStrip(props: { tabs: Tab[]; active: string; onChange: (id: string) => void; end?: any }) {
  return (
    <div
      role="tablist"
      style={{
        display: "flex",
        "align-items": "center",
        gap: "6px",
        height: "32px",
        padding: "0 8px",
        "border-bottom": `1px solid ${border}`,
        "flex-shrink": 0,
        overflow: "hidden",
      }}
    >
      <For each={props.tabs}>
        {(tab) => {
          const active = () => props.active === tab.id
          return (
            <button
              type="button"
              role="tab"
              aria-selected={active()}
              class="sched-tab"
              data-active={active()}
              onClick={() => props.onChange(tab.id)}
              style={{
                height: "100%",
                padding: "6px",
                border: "none",
                "border-bottom": `1px solid ${active() ? faint : "transparent"}`,
                background: "transparent",
                color: active() ? text : muted,
                "font-size": "13px",
                "font-weight": 440,
                "letter-spacing": "-0.04px",
                "font-variant-numeric": "tabular-nums",
                display: "inline-flex",
                "align-items": "center",
                gap: "6px",
              }}
            >
              <span>{tab.label}</span>
              <Show when={tab.count !== undefined}>
                <span style={{ color: faint, "font-size": "11px", "font-weight": 440 }}>{tab.count}</span>
              </Show>
            </button>
          )
        }}
      </For>
      <div style={{ flex: 1 }} />
      {props.end}
    </div>
  )
}

function HeaderBar(props: { children: any }) {
  return (
    <div
      style={{
        display: "flex",
        "align-items": "center",
        gap: "8px",
        padding: "10px 12px",
        "border-bottom": `1px solid ${border}`,
        "flex-shrink": 0,
        "min-height": "44px",
        "box-sizing": "border-box",
      }}
    >
      {props.children}
    </div>
  )
}

function KeyValueRow(props: { label: string; children: any; last?: boolean }) {
  return (
    <div
      style={{
        display: "flex",
        "align-items": "baseline",
        gap: "16px",
        padding: "8px 0",
        "border-bottom": props.last ? undefined : `0.5px solid ${border}`,
        "min-width": 0,
      }}
    >
      <span style={{ color: muted, "font-size": "13px", "font-weight": 440, "flex-shrink": 0 }}>{props.label}</span>
      <span
        style={{
          color: text,
          "font-size": "13px",
          "font-weight": 440,
          "line-height": "20px",
          "text-align": "right",
          "margin-left": "auto",
          "min-width": 0,
          "overflow-wrap": "anywhere",
        }}
      >
        {props.children}
      </span>
    </div>
  )
}

function EmptyState(props: { title: string; description: string; children?: any }) {
  return (
    <div
      style={{
        flex: 1,
        display: "flex",
        "flex-direction": "column",
        "align-items": "center",
        "justify-content": "center",
        gap: "8px",
        padding: "32px 16px",
        "text-align": "center",
      }}
    >
      <div style={{ color: text, "font-size": "13px", "font-weight": 530, "letter-spacing": "-0.04px" }}>
        {props.title}
      </div>
      <div style={{ color: muted, "font-size": "13px", "font-weight": 440, "line-height": "20px", "max-width": "300px" }}>
        {props.description}
      </div>
      {props.children}
    </div>
  )
}

function ErrorNotice(props: { ctx: any; children: any }) {
  return (
    <div
      style={{
        display: "flex",
        "align-items": "flex-start",
        gap: "8px",
        color: danger,
        "font-size": "13px",
        "font-weight": 440,
        "line-height": "20px",
        background: `color-mix(in srgb, ${danger} 8%, transparent)`,
        border: `0.5px solid ${danger}`,
        "border-radius": "var(--radius-md, 6px)",
        padding: "8px 10px",
        "min-width": 0,
      }}
    >
      <span style={{ "flex-shrink": 0, "margin-top": "2px" }}>
        <props.ctx.ui.Icon name="circle-exclamation" size="small" />
      </span>
      <div style={{ "min-width": 0, "overflow-wrap": "anywhere" }}>{props.children}</div>
    </div>
  )
}

// The chats the runs of a `{ subagent }` task created. The engine names each one
// from the automation id and lives in the automation's directory, so they are
// found without guessing by title. `undefined` means the list could not be read.
const RUN_CHAT_PAGE = 200
const RUN_CHAT_PAGES = 50

async function runChatsFor(server: any, row: Row): Promise<string[] | undefined> {
  if (row.action.type !== "prompt" || !row.action.to?.subagent) return []
  const list = server?.client?.session?.list
  if (typeof list !== "function") return undefined
  const prefix = `ses_${row.id}_`
  const found = new Set<string>()
  let cursor: string | undefined
  try {
    for (let page = 0; page < RUN_CHAT_PAGES; page++) {
      const result = await list.call(server.client.session, {
        directory: row.directory,
        limit: RUN_CHAT_PAGE,
        ...(cursor ? { cursor } : {}),
      })
      for (const chat of result?.data ?? []) {
        if (typeof chat?.id === "string" && chat.id.startsWith(prefix) && isRunSessionID(chat.id)) {
          found.add(chat.id)
        }
      }
      cursor = result?.cursor?.next ?? undefined
      if (!cursor) break
    }
  } catch {
    return undefined
  }
  // A run that is still working keeps its chat: deleting it would cut the run off.
  found.delete(runSessionID(row.id, row.runCount + 1))
  return [...found]
}

function plural(count: number, one: string, many: string) {
  return count === 1 ? one : many
}

// One delete path for the task screen's overflow menu and every task row's
// menu, so the confirmation copy, the chat cascade and the toast stay in step.
async function deleteTask(ctx: any, monitor: Monitor, row: Row) {
  const sessionID = targetSessionID(row)
  const child = row.action.type === "prompt" && !!row.action.to?.subagent
  const owned = monitor.ownsChat(row)
  const shared = !!sessionID && monitor.rows().some(
    (other) =>
      other.key !== row.key &&
      other.server === row.server &&
      targetSessionID(other) === sessionID,
  )
  // Child-run chats are the task's own by construction; a chat another task still
  // uses is kept even when it is one of them.
  const found = await runChatsFor(ctx.servers.get(row.server), row)
  const runChats = found?.filter((id) => !(shared && id === sessionID))
  const keepChat = sessionID ? chatTitle(ctx, row.server, sessionID) : ""
  const runCount = runChats?.length ?? 0
  const ok = await ctx.dialogs.confirm({
    title: "Delete automation?",
    description: !child && !sessionID
      ? `“${row.name}” will stop and be removed.`
      : owned && shared
        ? `“${row.name}” will stop and be removed. Its chat stays because another task uses it.`
        : owned
          ? `“${row.name}” will stop and be removed, together with its chat and messages.`
          : runChats === undefined
            ? `“${row.name}” will stop and be removed. Its run chats stay: they could not be checked.`
            : runCount
              ? `“${row.name}” will stop and be removed, together with the ${runCount} ${plural(runCount, "chat", "chats")} its runs created.`
              : child
                ? `“${row.name}” will stop and be removed. It has no run chats.`
                : `“${row.name}” will stop and be removed. Its chat “${keepChat}” stays: the plugin did not create it.`,
    confirm: "Delete",
    danger: true,
  })
  if (!ok) return false
  const server = ctx.servers.get(row.server)
  if (!server) throw new Error("Server is no longer connected")
  await server.client.experimental.automation.delete({ automationID: row.id })
  const removeChat = async (id: string, strict: boolean) => {
    const openTab = ctx.tabs
      .list()
      .find((item: any) => item.session?.id === id && item.session?.server?.id === row.server)
    if (openTab) ctx.tabs.close(openTab.key)
    try {
      await server.client.session.remove({ sessionID: id })
      return true
    } catch (error) {
      if (/not found|404/i.test(errorMessage(error))) return true
      if (strict) throw error
      return false
    }
  }
  if (owned && !shared && sessionID) await removeChat(sessionID, true)
  let failed = 0
  for (const id of runChats ?? []) {
    if (!(await removeChat(id, false))) failed += 1
  }
  ctx.toast.show({
    variant: "success",
    title: "Automation deleted",
    description: !child && !sessionID
      ? "The task was removed."
      : owned && shared
        ? "The task was removed. Its chat is still used by another task."
        : owned
          ? "The task and its chat were removed."
          : runChats === undefined
            ? "The task was removed. Its run chats could not be checked and were kept."
            : runCount
              ? `The task and the ${runCount} ${plural(runCount, "chat", "chats")} its runs created were removed${failed ? `; ${failed} could not be removed` : ""}.`
              : child
                ? "The task was removed. It had no run chats."
                : "The task was removed. Its chat was kept.",
  })
  return true
}

// The busy state a delete runs under: one refresh after a real delete, and the
// same error toast as the other task actions.
function createRemover(ctx: any, monitor: Monitor) {
  const [busy, setBusy] = createSignal(false)
  const remove = async (row: Row) => {
    if (busy()) return
    setBusy(true)
    try {
      if (!(await deleteTask(ctx, monitor, row))) return
      await monitor.refresh()
    } catch (error) {
      ctx.toast.show({ variant: "error", title: "Automation failed", description: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }
  return { busy, remove }
}

function RowButton(props: {
  ctx: any
  monitor: Monitor
  row: Row
  session?: DockedSession
  selected: boolean
  unread: boolean
  dialog?: DialogHandle
  onClick: () => void
  onEdit: () => void
  onDuplicate: () => void
}) {
  const [busy, setBusy] = createSignal(false)
  const remover = createRemover(props.ctx, props.monitor)
  const disabled = () => busy() || remover.busy()

  const toggle = async () => {
    if (disabled()) return
    setBusy(true)
    try {
      const server = props.ctx.servers.get(props.row.server)
      if (!server) throw new Error("Server is no longer connected")
      if (props.row.status === "paused") {
        await server.client.experimental.automation.resume({ automationID: props.row.id })
      } else {
        await server.client.experimental.automation.pause({ automationID: props.row.id })
      }
      await props.monitor.refresh()
    } catch (error) {
      props.ctx.toast.show({ variant: "error", title: "Automation failed", description: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const openChat = () => {
    if (!openTaskChat(props.ctx, props.row)) {
      props.ctx.toast.show({ variant: "error", title: "No chat to open", description: "This run has not created a chat yet." })
      return
    }
    props.dialog?.close()
  }

  // The task screen keeps these actions; the row menu is the second way in, so a
  // user who stays in the list can still act on a task.
  const items = () => [
    ...(targetSessionID(props.row)
      ? [{ label: "Open chat", icon: "bubble-5", onSelect: openChat }]
      : []),
    ...(props.row.status !== "done"
      ? [
          {
            label: props.row.status === "paused" ? "Resume" : "Pause",
            icon: props.row.status === "paused" ? "arrow-undo-down" : "stop",
            disabled: disabled(),
            onSelect: () => void toggle(),
          },
        ]
      : []),
    ...(props.row.trigger.type !== "event"
      ? [{ label: "Edit", icon: "edit", onSelect: () => props.onEdit() }]
      : []),
    { label: "Duplicate", icon: "copy", onSelect: () => props.onDuplicate() },
    { type: "separator" as const },
    { label: "Delete", icon: "trash", disabled: disabled(), onSelect: () => void remover.remove(props.row) },
  ]

  const subtitle = () => {
    const parts = [cadence(props.row), targetsChat(props.row, props.session) ? inThisChat : listDestination(props.ctx, props.row)]
    if (props.row.multiServer) parts.unshift(props.row.serverLabel)
    return parts.join(" · ")
  }
  return (
    <div
      class="sched-row"
      role="button"
      tabIndex={0}
      data-selected={props.selected}
      aria-pressed={props.selected}
      onClick={props.onClick}
      onKeyDown={(event) => {
        // The menu trigger and its items keep their own keys.
        if (event.target !== event.currentTarget) return
        if (event.key !== "Enter" && event.key !== " ") return
        event.preventDefault()
        props.onClick()
      }}
      style={{
        width: "100%",
        "box-sizing": "border-box",
        "text-align": "left",
        background: props.selected ? panel2 : "transparent",
        "border-radius": "var(--radius-md, 6px)",
        padding: "8px 6px",
        display: "grid",
        "grid-template-columns": "minmax(0, 1fr) auto",
        "align-items": "start",
        "row-gap": "3px",
        "column-gap": "4px",
      }}
    >
      <span style={{ display: "flex", "align-items": "center", gap: "8px", width: "100%", "grid-column": "1", "grid-row": "1" }}>
        <Dot color={statusColor(props.row)} size={6} />
        <span style={{ color: text, "font-size": "13px", "font-weight": 530, "letter-spacing": "-0.04px", flex: 1, overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" }}>
          {props.row.name}
        </span>
        <Show when={props.unread}>
          <Dot color={success} size={6} />
        </Show>
        <span style={{ color: faint, "font-size": "11px", "font-weight": 440, "flex-shrink": 0 }}>{statusLabel(props.row)}</span>
      </span>
      <span style={{ "grid-column": "1", "grid-row": "2", color: muted, "font-size": "11px", "font-weight": 440, "padding-left": "14px", overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" }}>
        {subtitle()}
      </span>
      <Show when={props.row.status === "active" && props.row.nextDueAt}>
        <span style={{ "grid-column": "1", "grid-row": "3", color: faint, "font-size": "11px", "font-weight": 440, "padding-left": "14px" }}>
          Next {relative(props.row.nextDueAt)}
        </span>
      </Show>
      <div
        style={{ "grid-column": "2", "grid-row": "1", display: "flex", "align-items": "center", "margin": "-3px -2px 0 0" }}
        onClick={(event) => event.stopPropagation()}
      >
        <props.ctx.ui.Menu label={`Actions for ${props.row.name}`} items={items()} />
      </div>
    </div>
  )
}

type ChatEntry =
  | { kind: "user"; text: string }
  | { kind: "assistant"; text: string }

function toChatEntries(messages: any[]): ChatEntry[] {
  const entries: ChatEntry[] = []
  for (const message of messages) {
    if (message?.type === "user" && typeof message.text === "string" && message.text.trim()) {
      entries.push({ kind: "user", text: message.text.trim() })
      continue
    }
    if (message?.type === "assistant") {
      const content = Array.isArray(message.content) ? message.content : []
      const text = content
        .filter((part: any) => part?.type === "text" && typeof part.text === "string")
        .map((part: any) => part.text)
        .join("\n\n")
        .trim()
      if (text) entries.push({ kind: "assistant", text })
    }
  }
  return entries
}

function SessionChat(props: { ctx: any; messages: any[]; loading: boolean; error?: string }) {
  const entries = createMemo(() => toChatEntries(props.messages))
  let box: HTMLDivElement | undefined

  createEffect(() => {
    props.messages
    if (!box) return
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 48
    if (nearBottom) box.scrollTop = box.scrollHeight
  })

  return (
    <div
      ref={(element) => {
        box = element
      }}
      style={{
        display: "flex",
        "flex-direction": "column",
        gap: "14px",
        "min-height": "80px",
        "overflow-y": "auto",
        padding: "2px",
        "font-size": "13px",
        "line-height": "20px",
      }}
    >
      <Show when={props.error}>
        <div style={{ color: danger, "font-size": "var(--font-size-small, 13px)" }}>{props.error}</div>
      </Show>
      <Show when={props.loading && entries().length === 0}>
        <div style={{ display: "flex", "justify-content": "center", padding: "16px" }}>
          <props.ctx.ui.Loader size="normal" />
        </div>
      </Show>
      <Show when={!props.loading && !props.error && entries().length === 0}>
        <EmptyState title="No matching messages" description="No unambiguous conversation was found for this run." />
      </Show>
      <For each={entries()}>
        {(entry) => (
          <Show
            when={entry.kind === "user"}
            fallback={
              <div style={{ "align-self": "stretch", "min-width": 0 }}>
                <props.ctx.ui.Markdown text={entry.text} />
              </div>
            }
          >
            <div
              style={{
                "align-self": "flex-end",
                "max-width": "85%",
                background: panel2,
                border: `0.5px solid ${border}`,
                "border-radius": "var(--radius-lg, 8px)",
                padding: "8px 11px",
                color: text,
                "font-size": "13px",
                "font-weight": 440,
                "line-height": "20px",
                "white-space": "pre-wrap",
                "overflow-wrap": "anywhere",
              }}
            >
              {entry.text}
            </div>
          </Show>
        )}
      </For>
    </div>
  )
}

function Detail(props: {
  ctx: any
  monitor: Monitor
  row: Row
  session?: DockedSession
  dialog?: DialogHandle
  onBack?: () => void
  onEdit: () => void
  onDuplicate: () => void
}) {
  const [busy, setBusy] = createSignal(false)
  const remover = createRemover(props.ctx, props.monitor)
  const [runRequestedAt, setRunRequestedAt] = createSignal(0)
  const [tab, setTab] = createSignal("details")
  const [selectedRun, setSelectedRun] = createSignal<number>()
  createEffect(() => {
    // A retained detail view may point to another task in the dialog.
    props.row.key
    setTab("details")
    setSelectedRun(undefined)
  })
  const history = createMemo(() => {
    const latest = latestRun(props.row)
    const stored = props.monitor.history(props.row)
    if (!latest) return stored.slice(0, 8)
    const recorded = stored.find(entry => entry.run === latest.run && entry.at === latest.at)
    return [recorded ?? latest, ...stored.filter(entry => entry.run !== latest.run)].slice(0, 8)
  })
  const activeRun = () => history().find(entry => entry.run === selectedRun()) ?? history()[0]
  const target = () => targetSessionID(props.row)

  const modelLabel = () => {
    const sessionID = target()
    if (!sessionID) return "—"
    const model = chatInfo(props.ctx, props.row.server, sessionID)?.model
    if (!model) return "—"
    return `${model.providerID}/${model.id}${model.variant ? ` · ${model.variant}` : ""}`
  }

  const sessionBusy = () => {
    const sessionID = target()
    if (!sessionID) return false
    const info = props.ctx.servers.get(props.row.server)?.data?.session?.get?.(sessionID)
    if (!info || info.time?.busy === undefined) return false
    return !(info.time.idle !== undefined && info.time.idle >= info.time.busy)
  }

  const running = () => sessionBusy() || runRequestedAt() > 0

  const run = async (action: () => Promise<void>) => {
    if (busy()) return
    setBusy(true)
    try {
      await action()
      await props.monitor.refresh()
    } catch (error) {
      props.ctx.toast.show({ variant: "error", title: "Automation failed", description: errorMessage(error) })
    } finally {
      setBusy(false)
    }
  }

  const summary = () => {
    const parts = [cadence(props.row), props.row.tz]
    if (props.row.status === "active" && props.row.nextDueAt) parts.push(`Next ${relative(props.row.nextDueAt)}`)
    if (targetsChat(props.row, props.session)) parts.push(inThisChat)
    if (props.row.multiServer) parts.push(props.row.serverLabel)
    return parts.join(" · ")
  }

  const hasChat = () => !!target()
  const tabs: Tab[] = [
    { id: "details", label: "Details" },
    { id: "runs", label: "Runs" },
  ]

  const toggle = () =>
    run(async () => {
      const server = props.ctx.servers.get(props.row.server)
      if (!server) throw new Error("Server is no longer connected")
      if (props.row.status === "paused") {
        await server.client.experimental.automation.resume({ automationID: props.row.id })
      } else {
        await server.client.experimental.automation.pause({ automationID: props.row.id })
      }
    })

  const remove = () => void remover.remove(props.row)

  const startRun = () => {
    if (props.row.action.type !== "prompt") return
    if (busy() || running()) return
    const sessionID = target()
    if (!sessionID) {
      props.ctx.toast.show({
        variant: "error",
        title: "No chat to run in",
        description: "This task has not created its chat yet.",
      })
      return
    }
    const server = props.ctx.servers.get(props.row.server)
    if (!server) {
      props.ctx.toast.show({ variant: "error", title: "Server is no longer connected", description: props.row.name })
      return
    }
    const text = props.row.action.prompt
    setRunRequestedAt(Date.now())
    props.monitor.markStarted(props.row.key)
    setTimeout(() => setRunRequestedAt(0), 5_000)
    void run(async () => {
      await server.client.session.prompt({ sessionID, text })
      props.ctx.toast.show({ variant: "success", title: "Task started", description: props.row.name })
    })
  }

  const openChat = () => {
    if (!openTaskChat(props.ctx, props.row)) {
      props.ctx.toast.show({ variant: "error", title: "No chat to open", description: "This run has not created a chat yet." })
      return
    }
    props.dialog?.close()
  }

  const detailsPane = () => (
    <>
      <Show when={props.row.action.type === "prompt"}>
        <PromptPreview ctx={props.ctx} prompt={props.row.action.type === "prompt" ? props.row.action.prompt : ""} />
      </Show>
      <KeyValueRow label="Next run">
        {props.row.nextDueAt ? `${dateTime(props.row.nextDueAt)} · ${relative(props.row.nextDueAt)}` : "—"}
      </KeyValueRow>
      <KeyValueRow label="Last run">
        {props.row.lastRunAt ? `${dateTime(props.row.lastRunAt)} · ${relative(props.row.lastRunAt)}` : "—"}
        <Show when={props.row.lastOutcome}>
          <span style={{ color: props.row.lastOutcome === "failed" ? danger : undefined }}>
            {" "}
            · {outcomeLabel(props.row.lastOutcome)}
          </span>
        </Show>
      </KeyValueRow>
      <KeyValueRow label="Runs">{props.row.runCount}</KeyValueRow>
      <KeyValueRow label="Created">{dateTime(props.row.time.created)}</KeyValueRow>
      <KeyValueRow label="Chat">{destination(props.ctx, props.row)}</KeyValueRow>
      <KeyValueRow label="Model">{modelLabel()}</KeyValueRow>
      <KeyValueRow label="Folder" last={!props.row.multiServer}>
        {props.row.directory}
      </KeyValueRow>
      <Show when={props.row.multiServer}>
        <KeyValueRow label="Server" last>
          {props.row.serverLabel}
        </KeyValueRow>
      </Show>
    </>
  )

  const runsPane = () => (
    <Show
      when={history().length > 0}
      fallback={<EmptyState title="No runs yet" description="Runs appear here after the task fires." />}
    >
      <div style={{ display: "flex", "flex-direction": "column", gap: "16px", "min-width": 0 }}>
        <div aria-label="Recent runs" style={{ display: "flex", "flex-direction": "column", gap: "4px", "min-width": 0 }}>
          <For each={history()}>
            {entry => (
              <props.ctx.ui.Button
                size="small"
                variant={activeRun()?.run === entry.run ? "neutral" : "ghost-muted"}
                onClick={() => setSelectedRun(entry.run)}
              >
                Run {entry.run} · {dateTime(entry.at)} · {outcomeLabel(entry.outcome)}
              </props.ctx.ui.Button>
            )}
          </For>
        </div>
        <Show when={activeRun()} keyed>
          {entry => (
            <section aria-label={`Run ${entry.run} conversation`} style={{ "min-width": 0 }}>
              <div style={{ color: text, "font-size": "13px", "font-weight": 530 }}>Run {entry.run} conversation</div>
              <Show when={entry.output}>
                <div class="sched-code" style={{ "max-height": "180px", "margin-top": "8px" }}>
                  <props.ctx.ui.Code content={entry.output!} language="text" />
                </div>
              </Show>
              <RunChat ctx={props.ctx} serverID={props.row.server} entry={entry} history={history()} />
            </section>
          )}
        </Show>
      </div>
    </Show>
  )

  return (
    <div style={{ display: "flex", "flex-direction": "column", flex: 1, "min-height": 0 }}>
      <HeaderBar>
        <Show when={props.onBack}>
          <props.ctx.ui.IconButton
            icon="arrow-left"
            label="Back"
            size="small"
            onClick={() => props.onBack?.()}
          />
        </Show>
        <Dot color={statusColor(props.row)} size={6} />
        <span
          style={{
            color: text,
            "font-size": "15px",
            "font-weight": 530,
            "line-height": "20px",
            "letter-spacing": "-0.13px",
            "min-width": 0,
            overflow: "hidden",
            "text-overflow": "ellipsis",
            "white-space": "nowrap",
          }}
        >
          {props.row.name}
        </span>
        <span
          style={{
            color: statusColor(props.row),
            "font-size": "11px",
            "font-weight": 530,
            "flex-shrink": 0,
            "white-space": "nowrap",
          }}
        >
          {statusLabel(props.row)}
        </span>
        <div style={{ flex: 1, "min-width": 0 }} />
        <div style={{ display: "flex", "align-items": "center", gap: "6px", "flex-shrink": 0 }}>
          <Show when={props.row.action.type === "prompt" && hasChat()}>
            <props.ctx.ui.Button
              variant="contrast"
              size="small"
              busy={running()}
              disabled={busy() || running()}
              onClick={() => void startRun()}
            >
              {running() ? "Running" : "Run task"}
            </props.ctx.ui.Button>
          </Show>
          <props.ctx.ui.Menu
            label="Task actions"
            items={[
              { label: "Open chat", onSelect: openChat },
              ...(props.row.status !== "done"
                ? [
                    {
                      label: props.row.status === "paused" ? "Resume" : "Pause",
                      disabled: busy(),
                      onSelect: () => void toggle(),
                    },
                  ]
                : []),
              ...(props.row.trigger.type !== "event"
                ? [{ label: "Edit", onSelect: () => props.onEdit() }]
                : []),
              { label: "Duplicate", onSelect: () => props.onDuplicate() },
              { type: "separator" as const },
              { label: "Delete", disabled: busy() || remover.busy(), onSelect: remove },
            ]}
          />
        </div>
      </HeaderBar>

      <div
        style={{
          padding: "8px 12px 12px",
          color: muted,
          "font-size": "11px",
          "font-weight": 440,
          "line-height": "16px",
          "min-width": 0,
          "overflow-wrap": "anywhere",
        }}
      >
        {summary()}
      </div>

      <TabStrip tabs={tabs} active={tab()} onChange={setTab} />
      <div style={{ display: "flex", "flex-direction": "column", flex: 1, "min-height": 0, "overflow-y": "auto", padding: "12px" }}>
        <div hidden={tab() !== "details"}>
          <Show when={props.row.key} keyed>
            {(_key: string) => detailsPane()}
          </Show>
        </div>
        <Show when={tab() === "runs"}>
          {runsPane()}
        </Show>
      </div>
    </div>
  )
}

function PromptPreview(props: { ctx: any; prompt: string }) {
  const [rendered, setRendered] = createSignal(true)
  const [height, setHeight] = createSignal(460)
  let content!: HTMLDivElement
  let drag: { id: number; y: number; height: number } | undefined
  const [viewportHeight, setViewportHeight] = createSignal(900)
  onMount(() => {
    const view = content.ownerDocument.defaultView
    if (!view) return
    const update = () => setViewportHeight(view.innerHeight)
    update()
    view.addEventListener("resize", update)
    onCleanup(() => view.removeEventListener("resize", update))
  })
  const heightLimit = () => Math.min(960, Math.floor(viewportHeight() * 0.85))
  const minHeight = () => Math.min(120, heightLimit())
  const resize = (next: number) => {
    setHeight(Math.max(minHeight(), Math.min(heightLimit(), Math.round(next))))
  }
  const visibleHeight = () => Math.min(heightLimit(), height())
  const actualHeight = () => content.getBoundingClientRect().height || visibleHeight()

  return (
    <section aria-label="Automation prompt" style={{ "padding-bottom": "12px", "min-width": 0 }}>
      <div style={{ display: "flex", "align-items": "center", "justify-content": "space-between", color: muted, "font-size": "11px", "padding-bottom": "4px" }}>
        <span>Prompt</span>
        <props.ctx.ui.IconButton
          icon={rendered() ? "outline-code-brackets" : "file-document"}
          label={rendered() ? "Show prompt source" : "Render prompt as Markdown"}
          size="small"
          onClick={() => {
            setRendered(!rendered())
            content.scrollTop = 0
          }}
        />
      </div>
      <div
        ref={content}
        role="region"
        aria-label={rendered() ? "Rendered prompt" : "Prompt source"}
        tabIndex={0}
        style={{
          height: `${height()}px`, "max-height": "min(960px, 85dvh)", "box-sizing": "border-box",
          overflow: "auto", "overflow-wrap": "anywhere", "min-width": 0,
          border: `0.5px solid ${border}`, "border-radius": "6px 6px 0 0",
        }}
      >
        <Show when={rendered()} fallback={<div class="sched-code"><props.ctx.ui.Code content={props.prompt} language="text" /></div>}>
          <div style={{ padding: "8px 12px" }}><props.ctx.ui.Markdown text={props.prompt} /></div>
        </Show>
      </div>
      <div
        class="sched-prompt-resize"
        role="separator"
        aria-label="Resize automation prompt"
        aria-orientation="horizontal"
        aria-valuemin={minHeight()}
        aria-valuemax={heightLimit()}
        aria-valuenow={visibleHeight()}
        tabIndex={0}
        style={{ height: "12px", display: "grid", "place-items": "center", color: faint, cursor: "row-resize", "touch-action": "none", "user-select": "none" }}
        onPointerDown={event => {
          if (event.button !== 0 || drag) return
          event.currentTarget.setPointerCapture(event.pointerId)
          drag = { id: event.pointerId, y: event.clientY, height: actualHeight() }
          event.preventDefault()
        }}
        onPointerMove={event => {
          if (drag?.id === event.pointerId) resize(drag.height + event.clientY - drag.y)
        }}
        onLostPointerCapture={() => { drag = undefined }}
        onKeyDown={event => {
          const step = event.shiftKey ? 64 : 16
          if (event.key === "ArrowDown") resize(actualHeight() + step)
          else if (event.key === "ArrowUp") resize(actualHeight() - step)
          else if (event.key === "Home") resize(120)
          else if (event.key === "End") resize(heightLimit())
          else return
          event.preventDefault()
        }}
      >
        <span aria-hidden="true" style={{ width: "24px", height: "2px", background: "currentColor", "border-radius": "2px" }} />
      </div>
    </section>
  )
}

function RunChat(props: { ctx: any; serverID: string; entry: HistoryEntry; history: HistoryEntry[] }) {
  const [loading, setLoading] = createSignal(false)
  const [error, setError] = createSignal<string>()
  const messageStore = () => props.ctx.servers.get(props.serverID)?.data?.session?.message
  const sessionID = () => props.entry.sessionID
  const eligible = () => hasRunDestination(props.entry)
  createEffect(() => {
    const id = sessionID()
    const store = messageStore()
    setError(undefined)
    setLoading(false)
    if (!eligible() || !id) return
    if (!store) { setError("The run’s destination is unavailable."); return }
    let current = true
    onCleanup(() => { current = false })
    setLoading(true)
    void Promise.resolve().then(() => store.sync(id))
      .catch((cause: unknown) => { if (current) setError(errorMessage(cause)) })
      .finally(() => { if (current) setLoading(false) })
  })
  const messages = () => {
    const id = sessionID()
    if (!eligible() || !id || loading() || error()) return []
    try {
      return messagesForRun(messageStore()?.list(id) ?? [], props.entry, props.history)
    } catch {
      return []
    }
  }
  return (
    <Show when={eligible()} fallback={<p style={{ color: muted, "font-size": "13px" }}>No conversation recorded for this run.</p>}>
      <SessionChat ctx={props.ctx} messages={messages()} loading={loading()} error={error()} />
    </Show>
  )
}

function toLocalInput(ms: number) {
  const date = new Date(ms)
  const pad = (value: number) => String(value).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function parseEvery(value: string): { n: number; unit: EveryUnit } {
  const match = value.trim().match(/^(\d+)\s+(second|minute|hour|day)s?$/i)
  if (!match) return { n: 1, unit: "hours" }
  const n = Number(match[1])
  const raw = match[2].toLowerCase()
  const unit: EveryUnit = raw.startsWith("second") ? "minutes" : raw.startsWith("minute") ? "minutes" : raw.startsWith("hour") ? "hours" : "days"
  return { n, unit }
}

function Field(props: { label: string; hint?: string; children: any }) {
  return (
    <label style={{ display: "flex", "flex-direction": "column", gap: "8px" }}>
      <span style={{ color: text, "font-size": "13px", "font-weight": 530, "letter-spacing": "-0.04px", "line-height": "16px" }}>{props.label}</span>
      {props.children}
      <Show when={props.hint}>
        <span style={{ color: muted, "font-size": "11px", "font-weight": 440, "line-height": "16px" }}>{props.hint}</span>
      </Show>
    </label>
  )
}

function ScheduledForm(props: {
  ctx: any
  monitor: Monitor
  row?: Row
  clone?: Row
  initialPrompt?: string
  targetSession?: any
  preferCurrent?: boolean
  embedded?: boolean
  onDone: (created: AutomationInfo, server: string) => void
  onCancel: () => void
  onOpenExisting?: (row: Row) => void
}) {
  const seed = () => props.row ?? props.clone

  const source = props.row ?? props.clone

  const original = () => {
    if (!source) return undefined
    const target = source.action.type === "prompt" ? source.action.to?.session : undefined
    const id = target ?? source.sessionID
    if (!id) return undefined
    const server = props.ctx.servers.get(source.server)
    if (!server) return undefined
    return {
      id,
      server,
      directory: source.directory,
      pending: false,
      key: `${source.server}\n${id}`,
    }
  }

  const current = () => (source ? original() : props.targetSession ?? props.ctx.sessions.current())

  const template = () => props.targetSession ?? props.ctx.sessions.current()
  const templateInfo = () => {
    const session = template()
    return session?.server?.data?.session?.get?.(session.id)
  }
  const templateModel = templateInfo()?.model

  const scheduledServer = () => {
    const servers = props.ctx.servers
      .list()
      .map((id: string) => props.ctx.servers.get(id))
      .filter((server: any) => server?.connected)
    return servers.find((server: any) => server.local) ?? servers[0]
  }

  // Optional Swarm: "new session" can be placed on another node, in a project chosen on that node.
  const swarm = useSwarm(props.ctx)
  const [nodeID, setNodeID] = createSignal("")
  const [nodeDir, setNodeDir] = createSignal("")
  const remoteNode = () => {
    const active = swarm()
    const id = nodeID()
    if (!active || !id || seed() || id === scheduledServer()?.id) return undefined
    return active.node(id)
  }
  const newServer = () => (remoteNode() ? props.ctx.servers.get(remoteNode()!.id) : scheduledServer())
  const newDirectory = () => (remoteNode() ? nodeDir() : getScheduledDirectory())
  const nodeBlocked = () => (targetMode() === "new" ? nodeBlockedReason(remoteNode()) : undefined)
  const chooseNode = (id: string) => {
    setNodeID(id)
    setNodeDir(swarm()?.node(id)?.defaultProject ?? "")
    setError(undefined)
    setModels([])
    if (targetMode() === "new") void loadModels()
  }

  const [name, setName] = createSignal(
    props.clone ? `${props.clone.name} copy` : props.row?.name ?? "",
  )
  const [nameEdited, setNameEdited] = createSignal(!!source)
  const [prompt, setPrompt] = createSignal(
    source?.action.type === "prompt" ? source.action.prompt : props.initialPrompt ?? "",
  )

  createEffect(() => {
    const value = prompt()
    if (source || nameEdited()) return
    setName(deriveName(value))
  })
  const [targetMode, setTargetMode] = createSignal<FormMode>(
    !source
      ? props.preferCurrent
        ? "current"
        : "new"
      : source.action.type === "prompt" && source.action.to?.subagent
        ? "child"
        : source.action.type === "prompt" && source.action.to?.session && source.action.to.session !== source.sessionID
          ? "other"
          : "current",
  )
  const [otherID, setOtherID] = createSignal(
    source?.action.type === "prompt" && source.action.to?.session ? source.action.to.session! : "",
  )
  const targetOptions = () => {
    const currentOption = { value: "current", label: "This session" }
    const rest = [
      { value: "other", label: "Another open chat" },
      { value: "child", label: "New child chat each run" },
    ]
    if (source) return [currentOption, ...rest]
    const newOption = { value: "new", label: "New session in Automations project" }
    return props.preferCurrent ? [currentOption, newOption, ...rest] : [newOption, currentOption, ...rest]
  }
  const initialTrigger = source?.trigger
  const initialEvery: { n: number; unit: EveryUnit } = initialTrigger?.type === "every" ? parseEvery(initialTrigger.every) : { n: 1, unit: "hours" }
  const [scheduleMode, setScheduleMode] = createSignal<ScheduleMode>(
    initialTrigger?.type === "at" ? "once" : initialTrigger?.type === "every" ? "every" : "cron",
  )
  const [onceAt, setOnceAt] = createSignal(
    initialTrigger?.type === "at" && !/^in\s/i.test(initialTrigger.at)
      ? (() => {
          const parsed = new Date(initialTrigger.at)
          return Number.isNaN(parsed.getTime()) ? toLocalInput(Date.now() + 10 * 60_000) : toLocalInput(parsed.getTime())
        })()
      : toLocalInput(Date.now() + 10 * 60_000),
  )
  const [everyN, setEveryN] = createSignal(String(initialEvery.n))
  const [everyUnit, setEveryUnit] = createSignal<EveryUnit>(initialEvery.unit)
  const [cron, setCron] = createSignal(initialTrigger?.type === "cron" ? initialTrigger.cron : "0 9 * * 1-5")
  const [tz, setTz] = createSignal(seed()?.tz ?? Intl.DateTimeFormat().resolvedOptions().timeZone)
  const [expires, setExpires] = createSignal(seed()?.expires ? toLocalInput(seed()!.expires!) : "")
  const [busy, setBusy] = createSignal(false)
  const [error, setError] = createSignal<string | undefined>()
  const [duplicate, setDuplicate] = createSignal<Row | undefined>()
  let submitting = false
  const [models, setModels] = createSignal<TaskModelOption[]>([])
  const [modelKey, setModelKey] = createSignal(
    templateModel ? `${templateModel.providerID}/${templateModel.id}` : "",
  )

  async function loadModels() {
    const server = newServer()
    if (!server) return
    const remote = !!remoteNode()
    const directory = newDirectory()
    try {
      const result = await server.client.model.list({
        ...(directory ? { location: { directory } } : {}),
        types: ["chat"],
      })
      const options: TaskModelOption[] = result.data
        .filter((model: any) => model.enabled !== false)
        .map((model: any) => {
          const id = model.modelID || model.id
          return {
            value: `${model.providerID}/${id}`,
            label: `${model.name} · ${model.providerID}`,
            id,
            providerID: model.providerID,
          }
        })
      // Another node may not have this chat's model; only offer what that node lists.
      if (server !== newServer()) return
      if (templateModel && !remote) {
        const value = `${templateModel.providerID}/${templateModel.id}`
        if (!options.some((option) => option.value === value)) {
          options.unshift({
            value,
            label: `${templateModel.providerID}/${templateModel.id}`,
            id: templateModel.id,
            providerID: templateModel.providerID,
            variant: templateModel.variant,
          })
        }
      }
      const unique = Array.from(new Map(options.map((option) => [option.value, option])).values())
      setModels(unique)
      if (!unique.some((option) => option.value === modelKey())) {
        setModelKey(unique[0]?.value ?? "")
      }
    } catch {
      // The task still inherits the creating chat's model when the catalog is unavailable.
    }
  }

  onMount(() => {
    if (targetMode() === "new") void loadModels()
  })

  const others = createMemo(() => {
    const active = current()
    const projectID = active?.server?.data?.session?.get?.(active.id)?.projectID
    return props.ctx.sessions
      .list()
      .filter((session: any) => session.id !== active?.id && !session.pending)
      .filter((session: any) => {
        if (!projectID) return true
        return session.server?.data?.session?.get?.(session.id)?.projectID === projectID
      })
  })

  const otherOptions = createMemo(() =>
    others().map((session: any) => ({
      value: session.id,
      label: chatTitle(props.ctx, session.server.id, session.id),
    })),
  )

  const buildTrigger = () => {
    if (scheduleMode() === "once") {
      const value = onceAt().trim()
      if (!value) throw new Error("Choose a date and time.")
      if (Number.isNaN(new Date(value).getTime())) throw new Error("Choose a valid date and time.")
      return { type: "at" as const, at: value, tz: tz().trim() || undefined }
    }
    if (scheduleMode() === "every") {
      const n = Number(everyN())
      if (!Number.isFinite(n) || n < 1) throw new Error("Interval must be at least 1.")
      if (everyUnit() === "minutes" && n < 1) throw new Error("The minimum interval is one minute.")
      return { type: "every" as const, every: `${Math.floor(n)} ${everyUnit()}`, tz: tz().trim() || undefined }
    }
    const expression = cron().trim()
    if (!expression) throw new Error("Enter a cron expression.")
    return { type: "cron" as const, cron: expression, tz: tz().trim() || undefined }
  }

  const expiry = () => {
    const value = expires().trim()
    if (!value) return undefined
    const parsed = new Date(value)
    if (Number.isNaN(parsed.getTime())) throw new Error("Choose a valid expiry date.")
    return parsed.toISOString()
  }

  const submit = async () => {
    if (submitting || busy()) return
    setError(undefined)
    setDuplicate(undefined)
    const wantsNewSession = targetMode() === "new" && !seed()
    const active = wantsNewSession ? undefined : current()
    if (!wantsNewSession && !active) {
      setError("Open a chat first, or choose a new session in the Automations project.")
      return
    }
    const desiredName = name().trim()
    if (!desiredName) {
      setError("Give the task a name.")
      return
    }
    if (!prompt().trim()) {
      setError("Enter the prompt to send on each run.")
      return
    }
    if (targetMode() === "other" && !otherID()) {
      setError("Choose the chat to receive the prompt.")
      return
    }

    if (wantsNewSession && remoteNode()) {
      const blocked = nodeBlocked()
      if (blocked) {
        setError(blocked)
        return
      }
      if (!nodeDir()) {
        setError(`Choose a project on ${remoteNode()!.name}.`)
        return
      }
    }

    const selfKey = props.row ? `${props.row.server}\0${props.row.id}` : undefined
    const targetServerID = wantsNewSession ? newServer()?.id : active?.server?.id
    const siblings = props.monitor.rows().filter((row) => row.key !== selfKey && row.server === targetServerID)
    const nameTaken = siblings.find(
      (row) => row.name.trim().toLowerCase() === desiredName.toLowerCase(),
    )
    if (nameTaken) {
      setDuplicate(nameTaken)
      setError(
        `A task named “${nameTaken.name}” already exists in this project. Choose a different name, or open the existing task.`,
      )
      return
    }

    const effectiveTarget =
      wantsNewSession || targetMode() === "child"
        ? undefined
        : targetMode() === "other"
          ? otherID()
          : active?.id
    if (effectiveTarget && !props.clone) {
      const normalized = prompt().trim()
      const promptTaken = siblings.find(
        (row) =>
          row.action.type === "prompt" &&
          row.action.prompt.trim() === normalized &&
          targetSessionID(row) === effectiveTarget,
      )
      if (promptTaken) {
        setDuplicate(promptTaken)
        setError(
          `This prompt is already scheduled in “${promptTaken.name}” for the same chat. Edit that task, or change the prompt.`,
        )
        return
      }
    }

    submitting = true
    setBusy(true)
    let createdSession: string | undefined
    let createdServer: any
    let createdAutomation = false
    try {
      const trigger = buildTrigger()
      const expiresAt = expiry()
      const action: any = { type: "prompt", prompt: prompt().trim() }
      let server: any
      let sessionID: string

      if (wantsNewSession) {
        const remote = remoteNode()
        server = newServer()
        if (!server) throw new Error(remote ? `${remote.name} is not connected.` : "The local OpenCode server is not connected.")
        const directory = newDirectory()
        if (!directory) {
          throw new Error(remote ? `Choose a project on ${remote.name}.` : "Set the Automations project directory in the plugin options.")
        }
        // On another node the local chat's model may not exist: use the node's listed choice or its default.
        const inheritedModel = remote ? undefined : templateInfo()?.model
        const selected = models().find((option) => option.value === modelKey())
        const chosenModel = selected
          ? selected.value === (inheritedModel ? `${inheritedModel.providerID}/${inheritedModel.id}` : "")
            ? inheritedModel
            : { id: selected.id, providerID: selected.providerID }
          : inheritedModel
        const session = await server.client.session.create({
          title: desiredName,
          location: { directory },
          ...(chosenModel ? { model: chosenModel } : {}),
        })
        createdSession = session.id
        sessionID = session.id
        action.to = { session: session.id }

        // A remote node's project keeps its own name; only the local Automations project is named "Automations".
        if (remote) swarm()?.track(server.id, session.id, desiredName)
        else try {
          const projects = await server.client.project.list()
          const project = projects.find((item: any) => item.id === session.projectID)
          if (project && project.name !== "Automations") {
            await server.client.project.update({ projectID: session.projectID, name: "Automations" })
          }
        } catch {
          // The project can already exist or be renamed later; the task still works.
        }
      } else {
        if (!active) throw new Error("No chat selected.")
        server = active.server
        sessionID = active.id
        if (targetMode() === "other") action.to = { session: otherID() }
        if (targetMode() === "child") action.to = { subagent: "general" }
      }

      const payload: any = {
        sessionID,
        name: desiredName,
        trigger,
        action,
      }
      createdServer = server
      if (expiresAt) payload.expires = expiresAt

      const created = (await server.client.experimental.automation.create(payload)) as AutomationInfo
      createdAutomation = true

      if (wantsNewSession && createdSession) {
        props.monitor.markOwned(`${server.id}\0${created.id}`, createdSession)
      }
      const replacementChat =
        targetMode() === "current" ? sessionID : targetMode() === "other" ? otherID() : undefined
      const previousOwner =
        props.row && props.monitor.ownsChat(props.row) ? targetSessionID(props.row) : undefined

      if (props.row) {
        const oldServer = props.ctx.servers.get(props.row.server)
        if (!oldServer) throw new Error("The original server is not connected.")
        try {
          await oldServer.client.experimental.automation.delete({ automationID: props.row.id })
        } catch (cause) {
          const rolledBack = await server.client.experimental.automation
            .delete({ automationID: created.id })
            .then(() => true)
            .catch(() => false)
          createdAutomation = false
          throw new Error(
            rolledBack
              ? `The old task could not be removed, so the replacement was rolled back. ${errorMessage(cause)}`
              : `The old task could not be removed and the replacement could not be rolled back. Delete “${created.name}” manually.`,
          )
        }
      }

      if (props.row?.status === "paused") {
        await server.client.experimental.automation
          .pause({ automationID: created.id })
          .catch(() => undefined)
      }
      if (previousOwner && replacementChat === previousOwner) {
        props.monitor.markOwned(`${server.id}\0${created.id}`, previousOwner)
      }
      await props.monitor.refresh()
      props.ctx.toast.show({
        variant: "success",
        title: props.row ? "Automation updated" : "Automation created",
        description: wantsNewSession
          ? remoteNode()
            ? `${created.name} · new session on ${remoteNode()!.name}`
            : `${created.name} · new session in Automations`
          : created.name,
      })
      props.onDone(created, server.id)
    } catch (cause) {
      if (createdSession && !createdAutomation) {
        await createdServer?.client.session.remove({ sessionID: createdSession }).catch(() => undefined)
      }
      setError(errorMessage(cause))
    } finally {
      submitting = false
      setBusy(false)
    }
  }

  return (
    <div style={{ display: "flex", "flex-direction": "column", flex: 1, "min-height": 0 }}>
      <HeaderBar>
        <Show when={props.embedded}>
          <props.ctx.ui.IconButton
            icon="arrow-left"
            label="Back"
            size="small"
            onClick={() => props.onCancel()}
          />
        </Show>
        <span
          style={{
            color: text,
            "font-size": "15px",
            "font-weight": 530,
            "line-height": "20px",
            "letter-spacing": "-0.13px",
            "min-width": 0,
            overflow: "hidden",
            "text-overflow": "ellipsis",
            "white-space": "nowrap",
          }}
        >
          {props.row ? "Edit automation" : props.clone ? "Duplicate automation" : "New automation"}
        </span>
      </HeaderBar>

      <div
        style={{
          padding: "8px 12px 0",
          color: muted,
          "font-size": "11px",
          "font-weight": 440,
          "line-height": "16px",
          "min-width": 0,
          "overflow-wrap": "anywhere",
        }}
      >
        {targetMode() === "new" && remoteNode()
          ? nodeDir()
            ? `Tied to: a new session in ${nodeDir()} on ${remoteNode()!.name}`
            : `Tied to: a new session on ${remoteNode()!.name}; choose a project.`
          : targetMode() === "new"
          ? getScheduledDirectory()
            ? `Tied to: a new session in ${getScheduledDirectory()}`
            : "Tied to: set the Automations project directory in the plugin options."
          : current()
            ? `Tied to: ${chatTitle(props.ctx, current().server.id, current().id)}`
            : "Open a chat to schedule work."}
      </div>

      <div
        style={{
          flex: 1,
          "min-height": 0,
          "overflow-y": "auto",
          padding: "12px",
          display: "flex",
          "flex-direction": "column",
          gap: "16px",
        }}
      >
        <Show when={props.row}>
          <div style={{ display: "flex", "align-items": "flex-start", gap: "8px", color: text, "font-size": "13px", "font-weight": 440, "line-height": "20px", background: panel, border: `0.5px solid ${border}`, "border-radius": "var(--radius-md, 6px)", padding: "8px 10px" }}>
            <span style={{ color: warning, "flex-shrink": 0, "margin-top": "2px" }}>
              <props.ctx.ui.Icon name="circle-exclamation" size="small" />
            </span>
            <span style={{ "min-width": 0 }}>Editing replaces the task, so its run count restarts. The chat and its messages are untouched.</span>
          </div>
        </Show>

        <Field label="Name">
          <props.ctx.ui.TextInput
            class="sched-field"
            label="Name"
            value={name()}
            invalid={!name().trim() && !!error()}
            onInput={(value: string) => {
              setNameEdited(true)
              setName(value)
              setError(undefined)
              setDuplicate(undefined)
            }}
          />
        </Field>

        <Field label="Prompt" hint="Write it so it still makes sense days from now, without this conversation.">
          <textarea
            class="sched-input"
            style={{ ...inputStyle, "min-height": "110px", "line-height": "20px", resize: "vertical", "font-family": "inherit" }}
            value={prompt()}
            onInput={(event) => {
              setPrompt(event.currentTarget.value)
              setError(undefined)
              setDuplicate(undefined)
            }}
            placeholder="Check the deploy, summarize what changed, and report only if something needs attention."
          />
        </Field>

        <div style={{ display: "grid", "grid-template-columns": "1fr 1fr", gap: "12px" }}>
          <Field label="Send to">
            <props.ctx.ui.Select
              label="Send to"
              value={targetMode()}
              onChange={(value: string) => setTargetMode(value as FormMode)}
              options={targetOptions()}
            />
          </Field>
          <Show when={targetMode() === "new" && swarm() && !seed()}>
            {(_) => {
              const NodePicker = swarm()!.NodePicker
              return (
                <div data-sched-node-picker style={{ display: "contents" }}>
                  <Field label="Run on" hint="The task runs on that server's own automation engine, also while this app is closed.">
                    <NodePicker label="Run on" require="automations" value={nodeID() || scheduledServer()?.id || ""} onChange={chooseNode} />
                  </Field>
                  <Show when={remoteNode()}>
                    {(node) => {
                      const ProjectPicker = swarm()!.ProjectPicker
                      return (
                        <Field label={`Project on ${node().name}`}>
                          <ProjectPicker
                            label={`Project on ${node().name}`}
                            node={node().id}
                            value={nodeDir()}
                            onChange={(directory: string) => {
                              setNodeDir(directory)
                              setError(undefined)
                              void loadModels()
                            }}
                          />
                        </Field>
                      )
                    }}
                  </Show>
                </div>
              )
            }}
          </Show>
          <Show when={nodeBlocked()}>
            {(reason) => (
              <div role="alert" data-sched-node-blocked style={{ color: warning, "font-size": "11px", "font-weight": 440, "line-height": "16px", "grid-column": "1 / -1" }}>
                {reason()}
              </div>
            )}
          </Show>
          <Show when={targetMode() === "new"}>
            <div style={{ color: muted, "font-size": "11px", "font-weight": 440, "line-height": "16px", "grid-column": "1 / -1" }}>
              {remoteNode()
                ? `Each task gets its own chat in the chosen project on ${remoteNode()!.name}. Its runs appear there, and the dashboard links to it.`
                : "Each task gets its own chat in the Automations project. Its runs appear there, and the dashboard links to it."}
            </div>
          </Show>
          <Show when={targetMode() === "other"}>
            <Field label="Chat">
              <props.ctx.ui.Select
                label="Chat"
                value={otherID()}
                placeholder={otherOptions().length ? "Choose a chat" : "No other open chats"}
                onChange={setOtherID}
                options={otherOptions()}
              />
            </Field>
          </Show>
          <Show when={targetMode() === "child"}>
            <Field label="Child agent" hint="Each run starts a fresh child session with this agent.">
              <props.ctx.ui.TextInput
                class="sched-field"
                label="Child agent"
                value="general"
                disabled
                onInput={() => undefined}
              />
            </Field>
          </Show>
        </div>

        <Show when={targetMode() === "new"}>
          <Field
            label="Model"
            hint={
              models().length > 0
                ? "The new task chat starts on this model."
                : "The new task chat inherits the model from this chat."
            }
          >
            <Show
              when={models().length > 0}
              fallback={
                <props.ctx.ui.TextInput
                  class="sched-field"
                  label="Model"
                  value={templateModel ? `${templateModel.providerID}/${templateModel.id}` : "Inherited from this chat"}
                  disabled
                  onInput={() => undefined}
                />
              }
            >
              <props.ctx.ui.Select
                label="Model"
                value={modelKey()}
                onChange={setModelKey}
                placeholder="Choose a model"
                options={models().map((option) => ({ value: option.value, label: option.label }))}
              />
            </Show>
          </Field>
        </Show>

        <div style={{ display: "grid", "grid-template-columns": "1fr 1fr", gap: "12px" }}>
          <Field label="Schedule">
            <props.ctx.ui.Select
              label="Schedule"
              value={scheduleMode()}
              onChange={(value: string) => setScheduleMode(value as ScheduleMode)}
              options={[
                { value: "once", label: "Once" },
                { value: "every", label: "Every interval" },
                { value: "cron", label: "Cron / calendar" },
              ]}
            />
          </Field>
          <Field label="Time zone">
            <props.ctx.ui.TextInput class="sched-field" label="Time zone" value={tz()} onInput={setTz} />
          </Field>
        </div>

        <Show when={scheduleMode() === "once"}>
          <Field label="Run at">
            <input class="sched-input" type="datetime-local" style={inputStyle} value={onceAt()} onInput={(event) => setOnceAt(event.currentTarget.value)} />
          </Field>
        </Show>

        <Show when={scheduleMode() === "every"}>
          <div style={{ display: "grid", "grid-template-columns": "120px 1fr", gap: "12px" }}>
            <Field label="Repeat every">
              <props.ctx.ui.TextInput class="sched-field" label="Repeat every" value={everyN()} onInput={setEveryN} />
            </Field>
            <Field label="Unit">
              <props.ctx.ui.Select
                label="Unit"
                value={everyUnit()}
                onChange={(value: string) => setEveryUnit(value as EveryUnit)}
                options={[
                  { value: "minutes", label: "Minutes" },
                  { value: "hours", label: "Hours" },
                  { value: "days", label: "Days" },
                ]}
              />
            </Field>
          </div>
        </Show>

        <Show when={scheduleMode() === "cron"}>
          <Field label="Cron expression" hint="Five fields: minute hour day-of-month month day-of-week. Runs at most once a minute.">
            <props.ctx.ui.TextInput
              class="sched-field"
              label="Cron expression"
              value={cron()}
              placeholder="0 9 * * 1-5"
              invalid={!cron().trim() && !!error()}
              onInput={setCron}
            />
          </Field>
          <div style={{ display: "flex", gap: "6px", "flex-wrap": "wrap" }}>
            <For each={[
              { label: "Daily 09:00", value: "0 9 * * *" },
              { label: "Weekdays 09:00", value: "0 9 * * 1-5" },
              { label: "Mondays 09:00", value: "0 9 * * 1" },
              { label: "Hourly", value: "0 * * * *" },
            ]}>
              {(preset) => (
                <props.ctx.ui.Button size="small" variant="ghost" onClick={() => setCron(preset.value)}>
                  {preset.label}
                </props.ctx.ui.Button>
              )}
            </For>
          </div>
        </Show>

        <Field label="Expires (optional)" hint="Leave empty to keep the task until you delete it.">
          <input class="sched-input" type="datetime-local" style={inputStyle} value={expires()} onInput={(event) => setExpires(event.currentTarget.value)} />
        </Field>

        <Show when={targetMode() === "child"}>
          <div style={{ color: muted, "font-size": "11px", "font-weight": 440, "line-height": "16px" }}>
            Each run creates a child session under this chat. The child does not report back, but the last child is linked from the task.
          </div>
        </Show>

        <Show when={error()}>
          <ErrorNotice ctx={props.ctx}>
            <div>{error()}</div>
            <Show when={duplicate()}>
              {(row) => (
                <div style={{ "margin-top": "6px" }}>
                  <props.ctx.ui.Button
                    size="small"
                    variant="ghost"
                    onClick={() => props.onOpenExisting?.(row())}
                    disabled={!props.onOpenExisting}
                  >
                    Open “{row().name}”
                  </props.ctx.ui.Button>
                </div>
              )}
            </Show>
          </ErrorNotice>
        </Show>
      </div>

      <div style={{ display: "flex", "justify-content": "flex-end", gap: "8px", padding: "12px", "border-top": `1px solid ${border}`, "flex-shrink": 0 }}>
        <props.ctx.ui.Button variant="ghost" onClick={props.onCancel}>
          Cancel
        </props.ctx.ui.Button>
        <props.ctx.ui.Button variant="contrast" busy={busy()} disabled={busy() || !!nodeBlocked()} onClick={() => void submit()}>
          {props.row ? "Save task" : "Create task"}
        </props.ctx.ui.Button>
      </div>
    </div>
  )
}

function ScheduledPanel(props: {
  ctx: any
  monitor: Monitor
  session?: () => DockedSession | undefined
  requested: () => { nonce: number; prompt?: string; session?: any; consumed?: boolean }
  onConsume: () => void
}) {
  const [mode, setMode] = createSignal<"list" | "create">("list")
  const [scoped, setScoped] = createSignal(true)
  const [preferCurrent, setPreferCurrent] = createSignal(false)
  const [editing, setEditing] = createSignal<Row | undefined>()
  const [clone, setClone] = createSignal<Row | undefined>()
  const [filter, setFilter] = createSignal<Filter>("all")
  const [query, setQuery] = createSignal("")
  const [selected, setSelected] = createSignal<string | undefined>()
  const [bootPrompt, setBootPrompt] = createSignal<string | undefined>()
  const [bootSession, setBootSession] = createSignal<any>()
  const [formNonce, setFormNonce] = createSignal(0)

  const docked = () => props.session?.()
  const scopedRows = createMemo(() => {
    const session = docked()
    const rows = props.monitor.rows()
    return scoped() && session ? rows.filter((row) => belongsToSession(row, session)) : rows
  })

  const counts = createMemo(() => {
    const rows = scopedRows()
    return {
      all: rows.length,
      active: rows.filter((row) => row.status === "active").length,
      paused: rows.filter((row) => row.status === "paused").length,
      done: rows.filter((row) => row.status === "done").length,
    }
  })

  const filtered = createMemo(() => {
    const needle = query().trim().toLowerCase()
    return scopedRows().filter((row) => {
      if (filter() !== "all" && row.status !== filter()) return false
      if (!needle) return true
      return [
        row.name,
        row.directory,
        row.serverLabel,
        row.action.type === "prompt" ? row.action.prompt : "",
        row.lastOutput ?? "",
        destination(props.ctx, row),
      ]
        .join(" ")
        .toLowerCase()
        .includes(needle)
    })
  })

  const selectedRow = createMemo(() => {
    const key = selected()
    if (!key) return undefined
    return filtered().find((row) => row.key === key)
  })

  const startCreate = (row?: Row, copy?: Row) => {
    setEditing(row)
    setClone(copy)
    setBootPrompt(undefined)
    const session = !row && !copy && scoped() ? docked() : undefined
    setBootSession(session)
    setPreferCurrent(!!session)
    setFormNonce((value) => value + 1)
    setMode("create")
  }

  // Opens a task's screen, clearing any filter (including the session scope) that would hide it.
  const reveal = (key: string) => {
    setEditing(undefined)
    setClone(undefined)
    setBootPrompt(undefined)
    setBootSession(undefined)
    setMode("list")
    setFilter("all")
    setQuery("")
    const session = docked()
    const row = props.monitor.rows().find((item) => item.key === key)
    if (scoped() && session && row && !belongsToSession(row, session)) setScoped(false)
    setSelected(key)
  }

  const done = (created: AutomationInfo, server: string) => reveal(`${server}\0${created.id}`)

  const openExisting = (row: Row) => reveal(row.key)

  onMount(() => {
    props.monitor.markSeen()
    const timer = setInterval(() => props.monitor.markSeen(), 5_000)
    onCleanup(() => clearInterval(timer))
  })

  createEffect(() => {
    const request = props.requested()
    if (request.nonce === 0 || request.consumed) return
    setEditing(undefined)
    setClone(undefined)
    setBootPrompt(request.prompt)
    setBootSession(request.session)
    setPreferCurrent(!!request.session)
    setFormNonce((value) => value + 1)
    setMode("create")
    props.onConsume()
  })

  return (
    <div
      style={{
        display: "flex",
        "flex-direction": "column",
        height: "100%",
        "min-height": 0,
        background: base,
        color: text,
      }}
    >
      <Styles />
      <Show when={mode() === "list" && !selectedRow()}>
        <HeaderBar>
          <Show
            when={props.monitor.activity()}
            fallback={<div style={{ flex: 1 }} />}
          >
            <span
              title={props.monitor.runningLabel()}
              style={{
                display: "inline-flex",
                "align-items": "center",
                gap: "5px",
                color: muted,
                "font-size": "11px",
                "min-width": 0,
                flex: 1,
              }}
            >
              {/* A due task is named, but only a running one spins. */}
              <Show when={props.monitor.runningRows().length > 0}>
                <props.ctx.ui.Loader size="small" />
              </Show>
              <span style={{ overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" }}>
                {props.monitor.runningLabel()}
              </span>
            </span>
          </Show>
          <props.ctx.ui.Button size="small" variant="contrast" icon="plus" onClick={() => startCreate()}>
            New task
          </props.ctx.ui.Button>
        </HeaderBar>

        <TabStrip
          tabs={[
            { id: "all", label: "All", count: counts().all },
            { id: "active", label: "Active", count: counts().active },
            { id: "paused", label: "Paused", count: counts().paused },
            { id: "done", label: "Done", count: counts().done },
          ]}
          active={filter()}
          onChange={(id) => setFilter(id as Filter)}
          end={
            docked() ? (
              <props.ctx.ui.Switch label="This session" checked={scoped()} onChange={setScoped} />
            ) : undefined
          }
        />

        <div style={{ padding: "8px 12px", "flex-shrink": 0 }}>
          <props.ctx.ui.TextInput class="sched-field" label="Search" value={query()} onInput={setQuery} placeholder="Search tasks" />
        </div>
      </Show>

      <Show when={props.monitor.error()}>
        <div style={{ margin: "8px 12px 0" }}>
          <ErrorNotice ctx={props.ctx}>{props.monitor.error()}</ErrorNotice>
        </div>
      </Show>

      <Show when={mode() === "list"}>
        <Show when={!selectedRow()}>
          <div style={{ flex: 1, "min-height": 0, "overflow-y": "auto", padding: "0 6px 8px" }}>
            <Show
              when={props.monitor.loading() && props.monitor.rows().length === 0}
              fallback={
                <Show
                  when={filtered().length === 0}
                  fallback={
                    <For each={filtered()}>
                      {(row) => (
                        <RowButton
                          ctx={props.ctx}
                          monitor={props.monitor}
                          row={row}
                          session={docked()}
                          selected={false}
                          unread={!!row.lastRunAt && row.lastRunAt > props.monitor.seenAt(row.id)}
                          onClick={() => setSelected(row.key)}
                          onEdit={() => startCreate(row)}
                          onDuplicate={() => startCreate(undefined, row)}
                        />
                      )}
                    </For>
                  }
                >
                  <Show
                    when={scoped() && !!docked() && scopedRows().length === 0}
                    fallback={
                      <Show
                        when={props.monitor.rows().length === 0}
                        fallback={
                          <EmptyState
                            title="Nothing matches this filter"
                            description="Try another filter or clear the search."
                          />
                        }
                      >
                        <EmptyState
                          title="No automations yet"
                          description="Create a prompt that runs on its own schedule in the Automations project."
                        >
                          <props.ctx.ui.Button size="small" icon="plus" onClick={() => startCreate()}>
                            New task
                          </props.ctx.ui.Button>
                        </EmptyState>
                      </Show>
                    }
                  >
                    <EmptyState
                      title="No tasks for this session"
                      description="Schedule a prompt to run in this chat."
                    >
                      <props.ctx.ui.Button size="small" icon="plus" onClick={() => startCreate()}>
                        New task
                      </props.ctx.ui.Button>
                    </EmptyState>
                  </Show>
                </Show>
              }
            >
              <div style={{ display: "flex", "justify-content": "center", padding: "24px" }}>
                <props.ctx.ui.Loader size="normal" />
              </div>
            </Show>
          </div>
        </Show>

        <Show when={selectedRow()}>
          {(row) => (
            <Detail
              ctx={props.ctx}
              monitor={props.monitor}
              row={row()}
              session={docked()}
              onBack={() => setSelected(undefined)}
              onEdit={() => startCreate(row())}
              onDuplicate={() => startCreate(undefined, row())}
            />
          )}
        </Show>
      </Show>

      <Show when={mode() === "create"}>
        <Show when={mode() === "create" ? formNonce() : false} keyed={true}>
          {(((nonce: number) => (
            <ScheduledForm
              ctx={props.ctx}
              monitor={props.monitor}
              row={editing()}
              clone={clone()}
              initialPrompt={bootPrompt()}
              targetSession={bootSession()}
              preferCurrent={preferCurrent()}
              embedded
              onCancel={() => {
                setEditing(undefined)
                setClone(undefined)
                setMode("list")
              }}
              onDone={done}
              onOpenExisting={openExisting}
            />
          )) as any)}
        </Show>
      </Show>
    </div>
  )
}

function ScheduledDialog(props: {
  ctx: any
  monitor: Monitor
  dialog: DialogHandle
  initial?: { mode?: "list" | "create"; prompt?: string; session?: any }
}) {
  const [mode, setMode] = createSignal<"list" | "create">(props.initial?.mode === "create" ? "create" : "list")
  const [editing, setEditing] = createSignal<Row | undefined>()
  const [clone, setClone] = createSignal<Row | undefined>()
  const [filter, setFilter] = createSignal<Filter>("all")
  const [query, setQuery] = createSignal("")
  const [selected, setSelected] = createSignal<string | undefined>()
  const [bootPrompt, setBootPrompt] = createSignal(props.initial?.prompt)
  const [bootSession, setBootSession] = createSignal(props.initial?.session)
  const [formNonce, setFormNonce] = createSignal(props.initial?.mode === "create" ? 1 : 0)

  const counts = createMemo(() => {
    const rows = props.monitor.rows()
    return {
      all: rows.length,
      active: rows.filter((row) => row.status === "active").length,
      paused: rows.filter((row) => row.status === "paused").length,
      done: rows.filter((row) => row.status === "done").length,
    }
  })

  const filtered = createMemo(() => {
    const needle = query().trim().toLowerCase()
    return props.monitor.rows().filter((row) => {
      if (filter() !== "all" && row.status !== filter()) return false
      if (!needle) return true
      const haystack = [
        row.name,
        row.directory,
        row.serverLabel,
        row.action.type === "prompt" ? row.action.prompt : "",
        row.lastOutput ?? "",
        destination(props.ctx, row),
      ]
        .join(" ")
        .toLowerCase()
      return haystack.includes(needle)
    })
  })

  const selectedRow = createMemo(() => {
    const rows = filtered()
    return rows.find((row) => row.key === selected()) ?? rows[0]
  })

  const markVisibleSeen = () => {
    if (mode() === "list") props.monitor.markSeen()
  }

  onMount(() => {
    markVisibleSeen()
    const timer = setInterval(markVisibleSeen, 5_000)
    onCleanup(() => clearInterval(timer))
  })

  const startCreate = (row?: Row, copy?: Row) => {
    setEditing(row)
    setClone(copy)
    setBootPrompt(undefined)
    setBootSession(undefined)
    setFormNonce((value) => value + 1)
    setMode("create")
  }

  const done = (created: AutomationInfo, server: string) => {
    setEditing(undefined)
    setClone(undefined)
    setBootPrompt(undefined)
    setBootSession(undefined)
    setMode("list")
    setFilter("all")
    setQuery("")
    setSelected(`${server}\0${created.id}`)
  }

  const openExisting = (row: Row) => {
    setEditing(undefined)
    setClone(undefined)
    setBootPrompt(undefined)
    setBootSession(undefined)
    setMode("list")
    setFilter("all")
    setQuery("")
    setSelected(row.key)
  }

  const body = (
    <div style={{ display: "flex", "flex-direction": "column", gap: "12px", "min-height": 0 }}>
      <Styles />
      <Show when={props.monitor.error()}>
        <ErrorNotice ctx={props.ctx}>
          {props.monitor.error()}
          <Show when={props.monitor.error()?.toLowerCase().includes("disabled")}>
            <div style={{ color: muted, "margin-top": "5px" }}>
              Add <code>{"experimental.automations: true"}</code> to the OpenCode config, then reload.
            </div>
          </Show>
        </ErrorNotice>
      </Show>

      <Show when={mode() === "list"}>
        <TabStrip
          tabs={[
            { id: "all", label: "All", count: counts().all },
            { id: "active", label: "Active", count: counts().active },
            { id: "paused", label: "Paused", count: counts().paused },
            { id: "done", label: "Done", count: counts().done },
          ]}
          active={filter()}
          onChange={(id) => setFilter(id as Filter)}
        />

        <div style={{ display: "flex", gap: "8px", "align-items": "center" }}>
          <div style={{ flex: 1, "min-width": 0 }}>
            <props.ctx.ui.TextInput class="sched-field" label="Search" value={query()} onInput={setQuery} placeholder="Search tasks" />
          </div>
          <props.ctx.ui.Button size="small" icon="plus" onClick={() => startCreate()}>
            New task
          </props.ctx.ui.Button>
        </div>

        <div style={{ display: "flex", gap: "12px", "min-height": 0, height: "60vh" }}>
          <div style={{ width: "300px", "flex-shrink": 0, display: "flex", "flex-direction": "column", "min-height": 0, border: `0.5px solid ${border}`, "border-radius": "var(--radius-lg, 8px)", background: base, overflow: "hidden" }}>
            <div style={{ "overflow-y": "auto", flex: 1, padding: "6px" }}>
              <Show when={props.monitor.loading() && props.monitor.rows().length === 0}>
                <div style={{ display: "flex", "justify-content": "center", padding: "24px" }}>
                  <props.ctx.ui.Loader size="normal" />
                </div>
              </Show>
              <Show when={!props.monitor.loading() && filtered().length === 0}>
                <EmptyState
                  title={props.monitor.rows().length === 0 ? "No automations yet" : "Nothing matches this filter"}
                  description={
                    props.monitor.rows().length === 0
                      ? "Create one in the Automations project."
                      : "Try another filter or clear the search."
                  }
                />
              </Show>
              <For each={filtered()}>
                {(row) => (
                  <RowButton
                    ctx={props.ctx}
                    monitor={props.monitor}
                    row={row}
                    selected={selectedRow()?.key === row.key}
                    unread={!!row.lastRunAt && row.lastRunAt > props.monitor.seenAt(row.id)}
                    dialog={props.dialog}
                    onClick={() => setSelected(row.key)}
                    onEdit={() => startCreate(row)}
                    onDuplicate={() => startCreate(undefined, row)}
                  />
                )}
              </For>
            </div>
          </div>

          <div style={{ flex: 1, "min-width": 0, "min-height": 0, display: "flex", "flex-direction": "column", overflow: "hidden", border: `0.5px solid ${border}`, "border-radius": "var(--radius-lg, 8px)", background: base }}>
            <Show
              when={selectedRow()}
              fallback={<EmptyState title="No task selected" description="Select an automation from the list." />}
            >
              {(row) => (
                <Detail
                  ctx={props.ctx}
                  monitor={props.monitor}
                  row={row()}
                  dialog={props.dialog}
                  onEdit={() => startCreate(row())}
                  onDuplicate={() => startCreate(undefined, row())}
                />
              )}
            </Show>
          </div>
        </div>
      </Show>

      <Show when={mode() === "create"}>
        <div style={{ display: "flex", "flex-direction": "column", height: "60vh", "min-height": 0 }}>
          <Show when={mode() === "create" ? formNonce() : false} keyed={true}>
            {(((nonce: number) => (
              <ScheduledForm
                ctx={props.ctx}
                monitor={props.monitor}
                row={editing()}
                clone={clone()}
                initialPrompt={bootPrompt()}
                targetSession={bootSession()}
                onCancel={() => {
                  setEditing(undefined)
                  setClone(undefined)
                  setMode("list")
                }}
                onDone={done}
                onOpenExisting={openExisting}
              />
            )) as any)}
          </Show>
        </div>
      </Show>
    </div>
  )

  return (
    <props.ctx.ui.Dialog
      title="Automations"
      description="Chat-tied prompts that run on the OpenCode automations engine."
      size="x-large"
      footer={
        <div style={{ display: "flex", "justify-content": "flex-end", gap: "8px", width: "100%" }}>
          <props.ctx.ui.Button variant="ghost" onClick={props.dialog.close}>
            Close
          </props.ctx.ui.Button>
        </div>
      }
    >
      {body}
    </props.ctx.ui.Dialog>
  )
}

const setup: Plugin.Setup<typeof definition> = (ctx) => {
  const configuredDirectory = (ctx.options as any)?.directory
  if (typeof configuredDirectory === "string") configureScheduledDirectory(ctx, configuredDirectory)
  const monitor = createMonitor(ctx)
  let active: DialogHandle | undefined
  const panelKey = `${ctx.id}:main`
  const [createRequest, setCreateRequest] = createSignal<{ nonce: number; prompt?: string; session?: any; consumed?: boolean }>({
    nonce: 0,
    consumed: true,
  })

  const openDialog = (initial?: { mode?: "list" | "create"; prompt?: string; session?: any }) => {
    active?.close()
    active = ctx.dialogs.open((dialog) => (
      <ScheduledDialog
        ctx={ctx}
        monitor={monitor}
        dialog={dialog}
        initial={initial}
      />
    ))
  }

  const open = (
    initial?: { mode?: "list" | "create"; prompt?: string; session?: any },
    session: Parameters<typeof ctx.layout.open>[1] | undefined = ctx.sessions.current(),
  ) => {
    if (initial?.mode === "create") {
      setCreateRequest((current) => ({
        nonce: current.nonce + 1,
        prompt: initial.prompt,
        session: initial.session,
        consumed: false,
      }))
    }
    if (session) {
      // An explicit manager launch should reveal the panel even on a narrow
      // screen. Preserve the composer view when launching the create flow.
      ctx.layout.open(panelKey, session, initial?.mode === "create" ? { background: true } : undefined)
      return
    }
    setCreateRequest((current) => ({ ...current, consumed: true }))
    openDialog(initial)
  }

  // Keep direct chat navigation in the palette, independent of the manager.
  const openScheduledChats = async (session: DockedSession) => {
    if (monitor.loading() && monitor.rows().length === 0) await monitor.refresh()
    const chats = scheduledChatsFor(monitor.rows(), session)
    if (chats.length === 0) {
      ctx.toast.show({
        title: "No automation chats for this session",
        description: "Tasks that run in this chat show here. Open Automations from the chat header, the panel menu, or the command palette.",
      })
      return
    }
    let row = chats[0]
    if (chats.length > 1) {
      const picked = await ctx.dialogs.select<string>({
        title: "Automation chats",
        placeholder: "Search automation chats",
        options: chats.map((item) => ({
          title: item.name,
          value: item.key,
          description: chatStatusLine(item),
        })),
      })
      if (!picked) return
      row = chats.find((item) => item.key === picked) ?? chats[0]
    }
    if (!openTaskChat(ctx, row)) {
      ctx.toast.show({
        variant: "error",
        title: "No chat to open",
        description: "This task has not created its chat yet.",
      })
      return
    }
    monitor.markSeen([row.key])
  }

  // The tab matches the app's native Automations entry: a clock icon beside the
  // name. `title` stays the accessible name; the label only draws the trigger.
  const panelTab: any = {
    id: "main",
    title: "Automations",
    closable: "compact",
    label: () => (
      <span style={{ display: "inline-flex", "align-items": "center", gap: "4px", "min-width": 0 }}>
        <ctx.ui.Icon name="clock" size="small" />
        <span style={{ overflow: "hidden", "text-overflow": "ellipsis", "white-space": "nowrap" }}>Automations</span>
      </span>
    ),
  }

  ctx.add(Panel, {
    id: "main",
    region: "side",
    width: 560,
    mobile: { title: "Automations", order: 45, kind: "menu", icon: "clock" },
    list: (input: any) => (input.open.includes("main") ? [panelTab] : []),
    render: (panelProps) => (
      <ScheduledPanel
        ctx={ctx}
        monitor={monitor}
        session={() => panelProps.session}
        requested={createRequest}
        onConsume={() => setCreateRequest((current) => ({ ...current, consumed: true }))}
      />
    ),
  })

  ctx.add(MenuItem, (): any => {
    const session = ctx.sessions.current()
    const opened = !!session && ctx.layout.state(panelKey, session) !== "closed"
    return {
      menu: "session.panel",
      id: "open",
      title: "Automations",
      description: "Cron, interval and one-shot automations",
      order: 30,
      icon: "clock",
      keybind: `${ctx.id}.open`,
      opened,
      run: () => open(),
    }
  })

  ctx.add(Command, (): any => ({
    id: "chats",
    title: "Open automation chats for this session",
    description: "Go to an automation’s chat without opening the manager",
    keywords: "automation scheduled chat picker",
    group: "Automations",
    section: "session",
    run: () => {
      const session = ctx.sessions.current()
      if (session) return openScheduledChats(session)
    },
  }))

  ctx.add(Command, (): any => ({
    id: "open",
    title: "Automations",
    description: "Open automations",
    keywords: "automation schedule cron recurring job",
    group: "Automations",
    section: "session",
    bind: "mod+shift+s",
    run: () => open(),
  }))

  ctx.add(Command, (): any => ({
    id: "create",
    title: "Schedule a task…",
    description: "Create a recurring prompt in the Automations project",
    keywords: "automation schedule cron recurring",
    group: "Automations",
    section: "session",
    slash: { name: "schedule", arguments: true },
    run: (input?: string) => {
      const session = ctx.sessions.current()
      const composerText = ctx.screen.current()?.composer?.text?.()
      open({ mode: "create", prompt: input || composerText || "", session })
    },
  }))

  ctx.add(Slot, {
    at: "session.header",
    order: 20,
    render: (input) => (
      <ctx.ui.Button
        size="small"
        variant="ghost-muted"
        icon={monitor.running() ? undefined : "clock"}
        onClick={() => open(undefined, input.session)}
      >
        <Show when={monitor.running()}>
          <ctx.ui.Loader size="small" />
        </Show>
        {monitor.unread() > 0 ? `Automations (${monitor.unread()})` : "Automations"}
      </ctx.ui.Button>
    ),
  })

  ctx.add(Slot, {
    at: "session.location.menu",
    render: (input: any) => (
      <ctx.ui.MenuItem
        label="Schedule a task…"
        icon="clock"
        onSelect={() => {
          const composerText = ctx.screen.current()?.composer?.text?.()
          open({ mode: "create", prompt: composerText || "", session: input.session })
        }}
      />
    ),
  })
}

export default Plugin.define({ ...definition, setup })


