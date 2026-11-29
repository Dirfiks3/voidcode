import type { SessionMessageInfo, TokenUsageInfo } from "@opencode/client/promise"

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** The token total from one assistant step, measured against that model's context window. */
export function contextTelemetry(tokens: TokenUsageInfo, limit: number) {
  if (limit <= 0) return null
  const used = tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write
  return { percent: clamp(Math.round((used / limit) * 100), 0, 100), used, limit }
}

/** Share of this turn's tool calls that are streaming or running. Zero when the turn has no tools. */
export function loadPercent(messages: readonly SessionMessageInfo[]) {
  const start = messages.findLastIndex((message) => message.type === "user")
  const turn = start === -1 ? messages : messages.slice(start + 1)
  const parts = turn.flatMap((message) => (message.type === "assistant" ? message.content : []))
  const tools = parts.filter((part) => part.type === "tool")
  const active = tools.filter(
    (part) => part.type === "tool" && (part.state.status === "running" || part.state.status === "streaming"),
  )

  return tools.length === 0 ? 0 : Math.round((active.length / tools.length) * 100)
}

export function loadBar(percent: number) {
  const filled = clamp(Math.round(percent / 10), 0, 10)
  return "▓".repeat(filled) + "░".repeat(10 - filled)
}
