import {
  createEffect,
  createMemo,
  createSignal,
  Match,
  onCleanup,
  Switch,
  type Accessor,
  type Component,
} from "solid-js"
import { lastAssistantWithUsage } from "@opencode/client/solid"
import { useLanguage } from "@/runtime/i18n/language"
import type { ServerCtx } from "@/runtime/server/runtime"
import { transition, type CompanionState } from "./companion-machine"
import { contextTelemetry, formatTokens, generationRate, loadBar, loadPercent } from "./companion-metrics"
import "./thinkdere.css"

type Messages = ReturnType<ServerCtx["data"]["session"]["message"]["list"]>

type CatalogModel = { id?: string; name?: string; limit?: { context?: number } }
type CatalogProvider = { id?: string; models?: readonly CatalogModel[] | Record<string, CatalogModel> }
type ModelRef = { providerID: string; id: string }

function isModelMap(models: CatalogProvider["models"]): models is Record<string, CatalogModel> {
  return models !== undefined && !Array.isArray(models)
}

function findModel(providers: readonly CatalogProvider[] | undefined, providerID: string, modelID: string) {
  if (!providers) return undefined

  for (const provider of providers) {
    if (provider.id !== providerID) continue
    const models = provider.models
    const model = Array.isArray(models)
      ? models.find((item) => item.id === modelID)
      : isModelMap(models)
        ? models[modelID]
        : undefined

    if (model) return model
  }

  return undefined
}

function modelLabel(providers: readonly CatalogProvider[] | undefined, model: ModelRef | undefined) {
  if (!model) return null
  return findModel(providers, model.providerID, model.id)?.name ?? `${model.providerID}/${model.id}`
}

function hasError(messages: Messages) {
  const last = messages.findLast((message) => message.type === "assistant")
  return !!last?.error && last.error.type !== "aborted"
}

export const ThinkdereWidget: Component<{
  sessionID: Accessor<string | undefined>
  server: Accessor<ServerCtx | undefined>
}> = (props) => {
  const language = useLanguage()
  const [state, setState] = createSignal<CompanionState>({ type: "idle" })

  const session = createMemo(() => {
    const sessionID = props.sessionID()
    const server = props.server()
    if (!sessionID || !server) return undefined
    return { id: sessionID, server, info: server.data.session.get(sessionID) }
  })

  const providers = createMemo(() => {
    const current = session()
    if (!current) return undefined
    const directory = current.info?.location?.directory
    return current.server.data.location.provider.list(directory ? { directory } : undefined)
  })

  const messages = createMemo(() => {
    const current = session()
    if (!current) return [] as Messages
    return current.server.data.session.message.list(current.id) ?? []
  })

  // The widget only reports the live tail; scanning the whole transcript on every token was needless work.
  const recent = createMemo(() => {
    const list = messages()
    return list.length > 50 ? list.slice(-50) : list
  })

  const status = createMemo(() => {
    const current = session()
    if (!current) return "idle" as const
    return current.server.data.session.status(current.id) ?? "idle"
  })

  const usage = createMemo(() => {
    const list = recent()
    const boundary = session()?.info?.revert?.messageID
    // A boundary outside the tail lies before every message in it, so the tail can be read without one.
    return lastAssistantWithUsage(list, boundary && list.some((item) => item.id === boundary) ? boundary : undefined)
  })

  const modelRef = createMemo(() => {
    const message = usage() ?? recent().findLast((item) => item.type === "assistant")
    return session()?.info?.model ?? (message && "model" in message ? message.model : undefined)
  })

  const model = createMemo(() => {
    const ref = modelRef()
    return ref ? modelLabel(providers(), ref) : null
  })

  const context = createMemo(() => {
    const step = usage()
    const limit = step && findModel(providers(), step.model.providerID, step.model.id)?.limit?.context
    return step && limit ? contextTelemetry(step.tokens, limit) : null
  })
  const load = createMemo(() => loadPercent(recent()))
  const rate = createMemo(() => generationRate(recent()))

  let previousSession: string | undefined

  createEffect(() => {
    const sessionID = props.sessionID()
    const running = status() === "running"
    const failed = hasError(recent())
    const reset = sessionID !== previousSession

    previousSession = sessionID
    setState((current) => {
      const next = reset ? transition(current, { type: "reset" }) : current
      return transition(next, { type: "status", running, error: failed })
    })
  })

  createEffect(() => {
    if (state().type !== "success") return
    const timer = setTimeout(() => setState((current) => transition(current, { type: "settled" })), 4500)
    onCleanup(() => clearTimeout(timer))
  })

  const mood = () => state().type
  const bar = () => loadBar(load())

  return (
    <section
      class="thinkdere"
      data-state={mood()}
      data-slot="voidcode-thinkdere"
      aria-label={language.t("voidcode.companion.title")}
    >
      <svg class="thinkdere__portrait" viewBox="0 0 140 140" aria-hidden="true">
        <defs>
          <linearGradient id="thinkdere-hair" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stop-color="#030406" />
            <stop offset="0.52" stop-color="#121724" />
            <stop offset="1" stop-color="var(--voidcode-accent-b)" stop-opacity="0.5" />
          </linearGradient>
          <linearGradient id="thinkdere-hair-shine" x1="0" y1="0" x2="0.8" y2="1">
            <stop offset="0" stop-color="var(--voidcode-accent-a)" stop-opacity="0.7" />
            <stop offset="1" stop-color="var(--voidcode-accent-a)" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="thinkdere-skin" x1="0.2" y1="0" x2="0.8" y2="1">
            <stop offset="0" stop-color="#f3ded0" />
            <stop offset="0.62" stop-color="#ddbfae" />
            <stop offset="1" stop-color="#b89382" />
          </linearGradient>
          <linearGradient id="thinkdere-neck" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stop-color="#8c6b5e" stop-opacity="0.75" />
            <stop offset="1" stop-color="#8c6b5e" stop-opacity="0" />
          </linearGradient>
          <radialGradient id="thinkdere-iris" cx="0.42" cy="0.32" r="0.78">
            <stop offset="0" stop-color="#ffffff" />
            <stop offset="0.22" stop-color="var(--voidcode-accent-a)" />
            <stop offset="0.62" stop-color="var(--voidcode-accent-b)" />
            <stop offset="1" stop-color="#080b16" />
          </radialGradient>
          <linearGradient id="thinkdere-eye-gloss" x1="0" y1="0" x2="0.4" y2="1">
            <stop offset="0" stop-color="#ffffff" stop-opacity="0.9" />
            <stop offset="1" stop-color="#ffffff" stop-opacity="0" />
          </linearGradient>
        </defs>

        <g class="thinkdere__figure">
          <path
            class="thinkdere__shoulders"
            d="M16 140c3-19 18-26 40-31h28c22 5 37 12 40 31Z"
            fill="#050507"
            stroke="var(--voidcode-accent-b)"
            stroke-opacity="0.28"
          />
          <path d="M56 95h28v18c0 7 13 10 23 14H33c10-4 23-7 23-14Z" fill="url(#thinkdere-skin)" />
          <path d="M56 95c5 7 23 7 28 0v11c-8 6-20 6-28 0Z" fill="url(#thinkdere-neck)" />

          <g class="thinkdere__hair-back">
            <path
              d="M25 70C22 35 40 11 70 9c31-2 50 24 46 61l-5 37c-2 11-8 18-15 22 4-19 2-33-6-42-9 11-35 13-50 1-7 10-8 24-4 41-9-5-14-12-15-22Z"
              fill="url(#thinkdere-hair)"
              stroke="var(--voidcode-accent-a)"
              stroke-opacity="0.26"
            />
            <path
              d="M33 45c4-14 16-25 30-28"
              fill="none"
              stroke="url(#thinkdere-hair-shine)"
              stroke-width="2"
              stroke-linecap="round"
            />
            <path
              d="M105 47c-3-13-12-23-24-28"
              fill="none"
              stroke="url(#thinkdere-hair-shine)"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </g>

          <path
            d="M40 52c0-22 13-35 30-35s30 13 30 35v27c0 17-12 29-30 29S40 96 40 79Z"
            fill="url(#thinkdere-skin)"
            stroke="var(--voidcode-accent-a)"
            stroke-opacity="0.34"
          />
          <path d="M41 69c-7-4-10 3-6 10 2 4 6 6 9 5" fill="url(#thinkdere-skin)" />
          <path d="M99 69c7-4 10 3 6 10-2 4-6 6-9 5" fill="url(#thinkdere-skin)" />
          <path
            d="M68 73c-1 5-3 8-5 9 2 2 5 2 7 1"
            fill="none"
            stroke="#9c7567"
            stroke-opacity="0.55"
            stroke-width="1.2"
            stroke-linecap="round"
          />
          <ellipse class="thinkdere__blush" cx="49" cy="81" rx="6" ry="3" fill="var(--voidcode-accent-a)" />
          <ellipse class="thinkdere__blush" cx="91" cy="81" rx="6" ry="3" fill="var(--voidcode-accent-a)" />

          <g
            class="thinkdere__eyebrows"
            fill="none"
            stroke="var(--voidcode-accent-a)"
            stroke-width="1.8"
            stroke-linecap="round"
          >
            <Switch
              fallback={
                <>
                  <path d="M46 52c5-3 12-3 17 0" />
                  <path d="M94 52c-5-3-12-3-17 0" />
                </>
              }
            >
              <Match when={mood() === "error"}>
                <path d="M45 51l18 5" />
                <path d="M95 51l-18 5" />
              </Match>
              <Match when={mood() === "running"}>
                <path d="M46 53c5-2 12-2 17 1" />
                <path d="M94 53c-5-2-12-2-17 1" />
              </Match>
              <Match when={mood() === "success"}>
                <path d="M46 51c5-4 12-4 17-1" />
                <path d="M94 51c-5-4-12-4-17-1" />
              </Match>
            </Switch>
          </g>

          <g class="thinkdere__eyes">
            <g class="thinkdere__eye">
              <path d="M44 66c3-9 13-12 21-6 4 3 5 8 3 12-5 6-16 7-22 1-2-2-2-4-2-7Z" fill="#f4f8fb" />
              <ellipse class="thinkdere__iris" cx="56" cy="68" rx="7.6" ry="8.8" fill="url(#thinkdere-iris)" />
              <ellipse cx="56" cy="68" rx="3" ry="5.2" fill="#04060a" />
              <path
                d="M48 60c4-4 9-5 13-3"
                fill="none"
                stroke="url(#thinkdere-eye-gloss)"
                stroke-width="2.4"
                stroke-linecap="round"
              />
              <circle cx="53" cy="65" r="2.2" fill="#ffffff" opacity="0.95" />
              <circle cx="60" cy="72" r="1.2" fill="#ffffff" opacity="0.5" />
              <path d="M43 64c5-8 16-10 23-2" fill="none" stroke="#0a0c12" stroke-width="2.8" stroke-linecap="round" />
              <path
                d="M46 75c5 3 12 3 17-1"
                fill="none"
                stroke="#0a0c12"
                stroke-opacity="0.65"
                stroke-width="1.3"
                stroke-linecap="round"
              />
            </g>
            <g transform="translate(28 0)">
              <g class="thinkdere__eye">
                <path d="M44 66c3-9 13-12 21-6 4 3 5 8 3 12-5 6-16 7-22 1-2-2-2-4-2-7Z" fill="#f4f8fb" />
                <ellipse class="thinkdere__iris" cx="56" cy="68" rx="7.6" ry="8.8" fill="url(#thinkdere-iris)" />
                <ellipse cx="56" cy="68" rx="3" ry="5.2" fill="#04060a" />
                <path
                  d="M48 60c4-4 9-5 13-3"
                  fill="none"
                  stroke="url(#thinkdere-eye-gloss)"
                  stroke-width="2.4"
                  stroke-linecap="round"
                />
                <circle cx="53" cy="65" r="2.2" fill="#ffffff" opacity="0.95" />
                <circle cx="60" cy="72" r="1.2" fill="#ffffff" opacity="0.5" />
                <path
                  d="M43 64c5-8 16-10 23-2"
                  fill="none"
                  stroke="#0a0c12"
                  stroke-width="2.8"
                  stroke-linecap="round"
                />
                <path
                  d="M46 75c5 3 12 3 17-1"
                  fill="none"
                  stroke="#0a0c12"
                  stroke-opacity="0.65"
                  stroke-width="1.3"
                  stroke-linecap="round"
                />
              </g>
            </g>
          </g>

          <g class="thinkdere__hair-front">
            <path
              d="M34 61c1-28 16-43 36-43 22 0 37 15 36 44-7-10-15-16-24-19-2 9-8 16-17 21 2-9 1-15-3-20-8 10-18 15-28 17Z"
              fill="url(#thinkdere-hair)"
            />
            <path
              d="M43 45c5-12 15-19 28-20"
              fill="none"
              stroke="url(#thinkdere-hair-shine)"
              stroke-width="2.2"
              stroke-linecap="round"
            />
            <path
              d="M61 25c-2 10-6 17-14 23"
              fill="none"
              stroke="var(--voidcode-accent-a)"
              stroke-opacity="0.3"
              stroke-width="1.2"
              stroke-linecap="round"
            />
            <path
              d="M79 24c4 9 11 15 21 19"
              fill="none"
              stroke="var(--voidcode-accent-a)"
              stroke-opacity="0.24"
              stroke-width="1.2"
              stroke-linecap="round"
            />
            <path
              d="M35 60c7-3 13-9 16-16"
              fill="none"
              stroke="var(--voidcode-accent-a)"
              stroke-opacity="0.28"
              stroke-width="1.1"
              stroke-linecap="round"
            />
            <path
              d="M103 58c-6-3-11-8-14-14"
              fill="none"
              stroke="var(--voidcode-accent-a)"
              stroke-opacity="0.22"
              stroke-width="1.1"
              stroke-linecap="round"
            />
          </g>

          <g class="thinkdere__ahoge">
            <path
              d="M67 19c3-12 15-17 23-10 6 5 2 13-5 12-4-1-5-5-3-7"
              fill="none"
              stroke="var(--voidcode-accent-a)"
              stroke-width="2.2"
              stroke-linecap="round"
            />
            <path
              d="M69 19c5-7 12-9 17-6"
              fill="none"
              stroke="var(--voidcode-accent-b)"
              stroke-opacity="0.7"
              stroke-width="1.1"
              stroke-linecap="round"
            />
          </g>

          <g class="thinkdere__mouth" fill="none" stroke="#8a5c55" stroke-width="1.7" stroke-linecap="round">
            <Switch fallback={<path d="M65 91c3 2 7 2 10 0" />}>
              <Match when={mood() === "error"}>
                <path d="M66 92h8" />
              </Match>
              <Match when={mood() === "running"}>
                <path d="M66 92c2-1 6-1 8 0" />
              </Match>
              <Match when={mood() === "success"}>
                <path d="M64 89c4 5 8 5 12 0" />
              </Match>
            </Switch>
          </g>
        </g>
      </svg>

      <div class="thinkdere__metrics">
        <div class="thinkdere__metric thinkdere__metric--model" title={model() ?? undefined}>
          {language.t("voidcode.companion.model", { model: model() ?? "—" })}
        </div>
        <div class="thinkdere__metric">
          {language.t("voidcode.companion.load", {
            bar: bar(),
            percent: String(load()),
            rate: rate() ? `${rate()} tok/s` : "—",
          })}
        </div>
        <div class="thinkdere__metric">
          {language.t("voidcode.companion.context", {
            percent: context() ? String(context()!.percent) : "—",
            used: context() ? formatTokens(context()!.used) : "—",
            limit: context() ? formatTokens(context()!.limit) : "—",
          })}
        </div>
      </div>
    </section>
  )
}
