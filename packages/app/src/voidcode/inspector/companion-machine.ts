export type CompanionState = { type: "idle" } | { type: "running" } | { type: "success" } | { type: "error" }

export type CompanionEvent =
  | { type: "status"; running: boolean; error: boolean }
  | { type: "settled" }
  | { type: "reset" }

export function transition(state: CompanionState, event: CompanionEvent): CompanionState {
  if (event.type === "reset") return { type: "idle" }

  if (event.type === "settled") return state.type === "success" ? { type: "idle" } : state

  if (event.running) return state.type === "running" ? state : { type: "running" }

  if (event.error) return state.type === "error" ? state : { type: "error" }

  if (state.type === "running") return { type: "success" }

  return state
}
