// Optional Swarm integration. This token is defined locally: Scheduled has no dependency on the Swarm package.
// When `opencode-swarm.nodes` v1 is active, the create form can place a new task chat on another OpenCode server
// ("node"), so the task runs on that node's own automation engine. Without Swarm nothing here renders.
import { Contract } from "@opencode/plugin/gui"
import type { JSX } from "solid-js"

export const SWARM_ID = "opencode-swarm.nodes"

export interface SwarmNode {
  readonly id: string
  readonly name: string
  readonly local: boolean
  readonly health: "healthy" | "degraded" | "offline" | "incompatible" | "unknown"
  readonly connected: boolean
  readonly compatible: boolean
  readonly capabilities: { readonly automations?: boolean; readonly shell?: boolean }
  readonly defaultProject?: string
}

export interface Swarm {
  readonly version: 1
  nodes(): readonly SwarmNode[]
  node(id: string): SwarmNode | undefined
  refreshProjects(id?: string): Promise<void>
  track(server: string, id: string, label?: string): void
  readonly NodePicker: (props: { value: string; label?: string; require?: "automations" | "shell"; onChange(id: string): void }) => JSX.Element
  readonly ProjectPicker: (props: { node: string; value: string; label?: string; onChange(directory: string): void }) => JSX.Element
}

const token = Contract.define<Swarm, typeof SWARM_ID>(SWARM_ID)

/** The active Swarm v1 provider, or undefined (pending, inactive, disabled or another version). Reactive. */
export function useSwarm(ctx: any): () => Swarm | undefined {
  const read = ctx.use?.(token)
  return () => {
    const live = read?.()
    return live?.status === "active" && live.value?.version === 1 ? live.value : undefined
  }
}

/** Why a node cannot take a new scheduled task, or undefined when it can. */
export function nodeBlockedReason(node: SwarmNode | undefined): string | undefined {
  if (!node) return undefined
  if (node.capabilities.automations === false) return `Enable experimental.automations on ${node.name}.`
  if (!node.connected || !node.compatible || (node.health !== "healthy" && node.health !== "degraded")) {
    return `${node.name} is not reachable right now.`
  }
  return undefined
}
