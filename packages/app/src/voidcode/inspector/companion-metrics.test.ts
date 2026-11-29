import { expect, test } from "bun:test"
import type { SessionMessageAssistant, SessionMessageInfo, TokenUsageInfo } from "@opencode/client/promise"
import { contextTelemetry, loadBar, loadPercent } from "./companion-metrics"

const user = (id: string): SessionMessageInfo => ({ id, time: { created: 0 }, type: "user", text: id })

function assistant(
  id: string,
  content: SessionMessageAssistant["content"],
  tokens?: TokenUsageInfo,
): SessionMessageInfo {
  return {
    id,
    time: { created: 0 },
    type: "assistant",
    agent: "main",
    model: { providerID: "opencode", id: "test-model" },
    content,
    tokens,
  }
}

const completed = (id: string): SessionMessageAssistant["content"][number] => ({
  type: "tool" as const,
  id,
  name: "read",
  state: { status: "completed" as const, input: {}, content: [{ type: "text" as const, text: "ok" }] },
  time: { created: 0 },
})

test("context percent sums every token bucket for the active model", () => {
  const tokens: TokenUsageInfo = { input: 100, output: 20, reasoning: 5, cache: { read: 20, write: 5 } }
  expect(contextTelemetry(tokens, 600)).toEqual({ percent: 25, used: 150, limit: 600 })
})

test("load counts active tools only in the current turn", () => {
  const percent = loadPercent([
    user("previous"),
    assistant("previous-answer", [
      {
        type: "tool",
        id: "old",
        name: "read",
        state: { status: "running", input: {}, metadata: {} },
        time: { created: 0 },
      },
    ]),
    user("current"),
    assistant("current-answer", [
      { type: "tool", id: "streaming", name: "read", state: { status: "streaming", input: "" }, time: { created: 0 } },
      {
        type: "tool",
        id: "running",
        name: "write",
        state: { status: "running", input: {}, metadata: {} },
        time: { created: 0 },
      },
      completed("done-1"),
      completed("done-2"),
    ]),
  ])

  expect(percent).toBe(50)
})

test("load bar maps a real percent onto ten cells", () => {
  expect(loadBar(50)).toBe("▓▓▓▓▓░░░░░")
  expect(loadBar(0)).toBe("░░░░░░░░░░")
})
