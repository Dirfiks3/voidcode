import type { SessionMessageInfo, TokenUsageInfo } from "@opencode/client/promise"

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** The token total from one assistant step, measured against that model's context window. */
export function contextTelemetry(tokens: TokenUsageInfo, limit: number) {
  if (limit <= 0) return null
  const used = tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write
  return { percent: clamp(Math.round((used / limit) * 100), 0, 100), used, limit }
}

export function formatTokens(value: number) {
  if (value < 1000) return `${value}`
  if (value < 1_000_000) return `${+(value / 1000).toFixed(value < 10_000 ? 1 : 0)}k`
  return `${+(value / 1_000_000).toFixed(value < 10_000_000 ? 1 : 0)}M`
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

export function generationRate(messages: readonly SessionMessageInfo[], now = Date.now()) {
  const last = messages.findLast((message) => message.type === "assistant")
  if (!last || last.type !== "assistant") return null
  if (last.time.completed) return null
  const started = last.time.firstToken ?? last.time.streamed ?? last.time.created
  const elapsed = (now - started) / 1000
  if (elapsed < 0.5) return null
  const out = last.tokens?.output ?? 0
  if (out <= 0) return null
  return Math.round(out / elapsed)
}

export function loadBar(percent: number) {
  const filled = clamp(Math.round(percent / 10), 0, 10)
  return "▓".repeat(filled) + "░".repeat(10 - filled)
}
