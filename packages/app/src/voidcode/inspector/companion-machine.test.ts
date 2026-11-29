import { expect, test } from "bun:test"
import { transition, type CompanionState } from "./companion-machine"

test("a running session settles into success only when it stops without an error", () => {
  const running = transition({ type: "idle" }, { type: "status", running: true, error: false })
  expect(running).toEqual({ type: "running" })
  expect(transition(running, { type: "status", running: false, error: false })).toEqual({ type: "success" })
})

test("an error wins over the success state and persists while it is still present", () => {
  const running = transition({ type: "idle" }, { type: "status", running: true, error: false })
  const error = transition(running, { type: "status", running: false, error: true })
  expect(error).toEqual({ type: "error" })
  expect(transition(error, { type: "status", running: false, error: true })).toBe(error)
})

test("only a success state can settle, and events that do not apply keep the same state", () => {
  const success = transition({ type: "running" }, { type: "status", running: false, error: false })
  expect(transition(success, { type: "settled" })).toEqual({ type: "idle" })

  const idle: CompanionState = { type: "idle" }
  expect(transition(idle, { type: "status", running: false, error: false })).toBe(idle)
  expect(transition(idle, { type: "settled" })).toBe(idle)
})

test("switching sessions drops the previous session's error", () => {
  const error = transition({ type: "idle" }, { type: "status", running: false, error: true })
  expect(transition(error, { type: "reset" })).toEqual({ type: "idle" })
})
