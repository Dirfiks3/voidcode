import { For, Show, createDeferred, createMemo, createSignal, type Accessor } from "solid-js"
import { createStore } from "solid-js/store"
import type { SessionMessageInfo } from "@opencode/client/promise"
import { Icon } from "@opencode/ui/icon"
import { TextInput } from "@opencode/ui/text-input"
import { writeClipboard } from "@opencode/session-ui/copy"
import { useLanguage } from "@/runtime/i18n/language"
import { sessionTodos } from "@/session/composer/todos"
import { showToast } from "@/shell/notifications/toast"
import {
  buildFileTree,
  combineArtifacts,
  combineDiffs,
  combineSteps,
  filterTree,
  MAX_SCAN,
  MAX_STEPS_SCAN,
  messageArtifacts,
  messageDiffs,
  messageSteps,
  recentMessages,
  type AgentStep,
  type Artifact,
  type FileDiff,
  type FileNode,
} from "./model"
import "./inspector.css"

export type InspectorViewProps = {
  messages: Accessor<SessionMessageInfo[]>
  files: Accessor<string[]>
  readFile: (path: string) => Promise<string | undefined>
  openFile: (path: string) => void
  writeFile?: (path: string, content: string) => Promise<boolean>
  ideOpen?: Accessor<boolean>
  onOpenIde?: () => void
}

/** A cheap change token for one message, covering every field the inspector parses. */
function messageRevision(message: SessionMessageInfo) {
  if (message.type !== "assistant") return message.type

  // Completed assistant messages are immutable for inspector parsing. Reading only coarse fields avoids subscribing to
  // every text/tool field in the whole scanned window on each streamed token (the old path re-ran the whole memo per
  // token on weak hardware).
  if (message.time.completed) {
    return `done:${message.time.completed}:${message.content.length}:${message.snapshot?.start ?? ""}:${message.snapshot?.end ?? ""}`
  }

  const content = message.content.map((part) => {
    if (part.type !== "tool") return `${part.type}:${part.text.length}`
    const input = part.state.input
    const size = typeof input === "string" ? input.length : Object.keys(input).length
    return `${part.name}:${part.state.status}:${size}`
  })

  return `live:${message.content.length}:${message.snapshot?.start ?? ""}:${content.join("|")}`
}

/**
 * Parses each message at most once per revision and keeps the result under its id. Streaming touches only the last
 * message, so the other entries stay cached; entries outside the window are dropped to keep the cache bounded.
 */
function messageParts<T>(limit: number, derive: (message: SessionMessageInfo) => T) {
  const cache = new Map<string, { revision: string; value: T }>()
  let prev: T[] | undefined

  return (messages: readonly SessionMessageInfo[]) => {
    const window = recentMessages(messages, limit)
    const live = new Set<string>()
    let same = !!prev && prev.length === window.length

    const values = window.map((message, index) => {
      live.add(message.id)
      const revision = messageRevision(message)
      const cached = cache.get(message.id)
      if (cached?.revision === revision) {
        if (same && prev![index] !== cached.value) same = false
        return cached.value
      }

      const value = derive(message)
      cache.set(message.id, { revision, value })
      same = false
      return value
    })

    for (const id of cache.keys()) if (!live.has(id)) cache.delete(id)
    if (same && prev) return prev
    prev = values
    return values
  }
}

function downloadText(name: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/plain;charset=utf-8" }))
  const link = document.createElement("a")
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 0)
}

function InspectorActions(props: { artifact: Artifact; openFile?: () => void }) {
  const language = useLanguage()
  const copy = async () => {
    const copied = await writeClipboard(props.artifact.content)
    showToast({
      variant: copied ? "success" : "error",
      title: language.t(copied ? "voidcode.inspector.copied" : "voidcode.inspector.copy"),
    })
  }

  return (
    <div class="voidcode-inspector__actions">
      <button type="button" class="voidcode-inspector__action" onClick={() => void copy()}>
        <Icon name="copy" />
        {language.t("voidcode.inspector.copy")}
      </button>
      <Show when={props.artifact.path && props.openFile}>
        <button type="button" class="voidcode-inspector__action" onClick={() => props.openFile?.()}>
          <Icon name="filetree" />
          {language.t("voidcode.inspector.open")}
        </button>
      </Show>
      <button
        type="button"
        class="voidcode-inspector__action"
        onClick={() => downloadText(props.artifact.path?.split("/").pop() ?? "artifact.txt", props.artifact.content)}
      >
        <Icon name="download" />
        {language.t("voidcode.inspector.export")}
      </button>
    </div>
  )
}

function ArtifactCard(props: { artifact: Artifact; openFile: (path: string) => void }) {
  const language = useLanguage()
  const preview = createMemo(() => {
    const value = props.artifact.content
    return value.length > 1200 ? value.slice(0, 1200) : value
  })

  return (
    <article class="voidcode-inspector__card">
      <div class="flex items-center justify-between gap-2">
        <span class="min-w-0 truncate font-medium text-v2-text-text-base">{props.artifact.title}</span>
        <span class="voidcode-inspector__badge">{language.t(`voidcode.inspector.kind.${props.artifact.kind}`)}</span>
      </div>
      <Show when={props.artifact.path}>
        {(path) => <div class="truncate text-[12px] text-v2-text-text-faint">{path()}</div>}
      </Show>
      <pre class="voidcode-inspector__preview">{preview()}</pre>
      <InspectorActions
        artifact={props.artifact}
        openFile={props.artifact.path ? () => props.openFile(props.artifact.path!) : undefined}
      />
    </article>
  )
}

export function ArtifactsView(props: InspectorViewProps) {
  const language = useLanguage()
  const parts = messageParts(MAX_SCAN, messageArtifacts)
  const artifacts = createMemo(() => combineArtifacts(parts(props.messages())))

  return (
    <Show when={artifacts().length > 0} fallback={<p>{language.t("voidcode.inspector.empty.artifacts")}</p>}>
      <For each={artifacts()}>{(artifact) => <ArtifactCard artifact={artifact} openFile={props.openFile} />}</For>
    </Show>
  )
}

function AgentStepCapsule(props: { step: AgentStep }) {
  const language = useLanguage()
  const [open, setOpen] = createSignal(false)
  const icon = () =>
    props.step.kind === "read" ? "eye" : props.step.kind === "shell" ? "terminal" : props.step.kind === "edit" ? "code" : "comment"

  return (
    <div class="voidcode-agent-capsule" data-status={props.step.status}>
      <button
        type="button"
        class="voidcode-inspector__row w-full"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <span class="voidcode-agent-capsule__icon"><Icon name={icon()} /></span>
        <span class="voidcode-agent-capsule__dot" aria-hidden="true" />
        <span class="min-w-0 flex-1 truncate text-start text-[13px] leading-[var(--line-height-base)]">
          {language.t(`voidcode.inspector.step.${props.step.kind}`)}
        </span>
        <span class="voidcode-inspector__badge">{props.step.detail.slice(0, 40)}</span>
      </button>
      <div class="voidcode-agent-capsule__log" data-open={open() ? "true" : undefined}>
        <div><pre class="voidcode-inspector__preview">{props.step.detail}</pre></div>
      </div>
    </div>
  )
}

export function PlanView(props: InspectorViewProps) {
  const language = useLanguage()
  const todos = createMemo(() => sessionTodos(recentMessages(props.messages(), MAX_SCAN)))
  const parts = messageParts(MAX_STEPS_SCAN, messageSteps)
  const steps = createMemo(() => combineSteps(parts(props.messages())))
  const done = createMemo(() => todos().filter((todo) => todo.status === "completed" || todo.status === "cancelled").length)
  const [expanded, setExpanded] = createSignal<number>()

  return (
    <Show when={todos().length > 0 || steps().length > 0} fallback={<p>{language.t("voidcode.inspector.empty.plan")}</p>}>
      <Show when={todos().length > 0}>
      <div class="voidcode-inspector__card">
        <div class="mb-3 flex items-center justify-between gap-2 text-[13px] leading-[var(--line-height-base)] text-v2-text-text-muted">
          <span>{language.t("voidcode.inspector.progress", { done: done(), total: todos().length })}</span>
          <span>{Math.round((done() / Math.max(1, todos().length)) * 100)}%</span>
        </div>
        <div class="voidcode-inspector__progress">
          <span style={{ width: `${Math.round((done() / Math.max(1, todos().length)) * 100)}%` }} />
        </div>
      </div>
      <For each={todos()}>
        {(todo, index) => {
          const statusKey =
            todo.status === "completed" ? "done" : todo.status === "in_progress" ? "active" : "pending"
          return (
            <div class="voidcode-inspector__card">
              <button
                type="button"
                class="voidcode-inspector__row w-full"
                aria-expanded={expanded() === index()}
                onClick={() => setExpanded(expanded() === index() ? undefined : index())}
              >
                <span
                  class="voidcode-status-orb"
                  data-status={todo.status === "in_progress" ? "running" : todo.status === "completed" ? "idle" : "error"}
                />
                <span class="min-w-0 flex-1 text-start text-[13px] leading-[var(--line-height-compact)] text-v2-text-text-base">
                  {todo.content}
                </span>
                <span class="voidcode-inspector__badge">{language.t(`voidcode.inspector.status.${statusKey}`)}</span>
              </button>
              <Show when={expanded() === index()}>
                <p class="mt-2 text-[12px] text-v2-text-text-faint">{todo.content}</p>
              </Show>
            </div>
          )
        }}
      </For>
      </Show>
      <Show when={steps().length > 0}>
        <div class="mt-3 flex flex-col gap-2">
          <For each={steps()}>{(step) => <AgentStepCapsule step={step} />}</For>
        </div>
      </Show>
    </Show>
  )
}

export function DiffsView(props: InspectorViewProps) {
  const language = useLanguage()
  const parts = messageParts(MAX_SCAN, messageDiffs)
  const diffs = createMemo<FileDiff[]>((previous) => combineDiffs(parts(props.messages()), previous), [])
  const [open, setOpen] = createStore<Record<string, boolean>>({})

  return (
    <Show when={diffs().length > 0} fallback={<p>{language.t("voidcode.inspector.empty.diffs")}</p>}>
      <For each={diffs()}>
        {(diff) => (
          <article class="voidcode-inspector__card">
            <div class="flex min-w-0 items-center justify-between gap-2">
              <button
                type="button"
                class="min-w-0 truncate text-start font-medium text-v2-text-text-base"
                onClick={() => setOpen(diff.path, !open[diff.path])}
              >
                {diff.path.split("/").pop() ?? diff.path}
              </button>
              <span class="flex shrink-0 items-center gap-1 font-mono text-[12px] leading-[var(--line-height-base)]">
                <span class="voidcode-inspector__badge" data-tone="add">+{diff.additions}</span>
                <span class="voidcode-inspector__badge" data-tone="remove">−{diff.deletions}</span>
              </span>
            </div>
            <div class="truncate text-[12px] text-v2-text-text-faint">{diff.path}</div>
            <button type="button" class="voidcode-inspector__action mt-2" onClick={() => setOpen(diff.path, !open[diff.path])}>
              <Icon name="chevron-down" />
              {language.t(open[diff.path] ? "voidcode.inspector.hideDiff" : "voidcode.inspector.showDiff")}
            </button>
            <Show when={open[diff.path]}>
              <pre class="voidcode-inspector__preview">
                <For each={diff.patch.split("\n").slice(0, 160)}>
                  {(line) => (
                    <div
                      classList={{
                        "voidcode-inspector__diff-add": line.startsWith("+"),
                        "voidcode-inspector__diff-remove": line.startsWith("-"),
                      }}
                    >
                      {line}
                    </div>
                  )}
                </For>
              </pre>
              <button type="button" class="voidcode-inspector__action" onClick={() => props.openFile(diff.path)}>
                <Icon name="filetree" />
                {language.t("voidcode.inspector.open")}
              </button>
            </Show>
          </article>
        )}
      </For>
    </Show>
  )
}

type Checkpoint = { id: string; time?: number; files: string[]; snapshot?: string }

const MAX_CHECKPOINT_SCAN = 50
const MAX_CHECKPOINTS = 80

function checkpointOf(message: SessionMessageInfo): Checkpoint | undefined {
  if (message.type !== "assistant") return undefined
  const snapshot = message.snapshot
  if (!snapshot?.end && !snapshot?.start) return undefined
  return {
    id: message.id,
    time: message.time.created,
    files: snapshot.files ? [...snapshot.files] : [],
    snapshot: snapshot.end ?? snapshot.start,
  }
}

export function CheckpointsView(props: InspectorViewProps) {
  const language = useLanguage()
  const parts = messageParts(MAX_CHECKPOINT_SCAN, checkpointOf)
  const checkpoints = createMemo(() =>
    parts(props.messages())
      .flatMap((checkpoint) => (checkpoint ? [checkpoint] : []))
      .reverse()
      .slice(0, MAX_CHECKPOINTS),
  )

  return (
    <>
      <Show
        when={checkpoints().length > 0}
        fallback={<p>{language.t("voidcode.inspector.empty.checkpoints")}</p>}
      >
        <div class="voidcode-inspector__list">
          <For each={checkpoints()}>
            {(cp) => (
              <article class="voidcode-inspector__card">
                <div class="flex min-w-0 items-center justify-between gap-2">
                  <span class="min-w-0 truncate text-[12px] text-v2-text-text-muted">
                    {cp.time ? new Date(cp.time).toLocaleString() : cp.id}
                  </span>
                  <Show when={cp.snapshot}>
                    <span class="shrink-0 font-mono text-[11px] text-v2-text-text-faint">{cp.snapshot?.slice(0, 8)}</span>
                  </Show>
                </div>
                <Show when={cp.files.length > 0}>
                  <div class="mt-2 flex flex-col gap-1">
                    <For each={cp.files.slice(0, 12)}>
                      {(f) => (
                        <button type="button" class="voidcode-inspector__row w-full" onClick={() => props.openFile(f)}>
                          <Icon name="file" />
                          <span class="min-w-0 flex-1 truncate text-start text-[13px] leading-[var(--line-height-compact)]">{f}</span>
                        </button>
                      )}
                    </For>
                    <Show when={cp.files.length > 12}>
                      <span class="text-[11px] text-v2-text-text-faint">+{cp.files.length - 12}</span>
                    </Show>
                  </div>
                </Show>
              </article>
            )}
          </For>
        </div>
      </Show>
    </>
  )
}

function visibleFiles(files: readonly string[]) {
  return files.filter((path) => path !== ".git" && !path.startsWith(".git/"))
}

function countFiles(nodes: readonly FileNode[]): number {
  let total = 0
  for (const node of nodes) {
    if (node.directory) total += countFiles(node.children)
    else total += 1
  }
  return total
}

export function FilesView(props: InspectorViewProps) {
  const language = useLanguage()
  const [query, setQuery] = createSignal("")
  const [open, setOpen] = createStore<Record<string, boolean>>({})
  const [limit, setLimit] = createSignal(200)
  // The tree is built once per file list; typing only re-filters the cached tree, and only after the browser is idle.
  const fullTree = createMemo(() => buildFileTree(visibleFiles(props.files())))
  const deferredQuery = createDeferred(query, { timeoutMs: 120 })
  const searching = createMemo(() => deferredQuery().trim().length > 0)
  const filtered = createMemo(() => filterTree(fullTree(), deferredQuery()))
  const count = createMemo(() => countFiles(fullTree()))
  const tree = createMemo(() => filtered().slice(0, limit()))
  const more = createMemo(() => Math.max(0, filtered().length - tree().length))

  const openIde = () => {
    if (props.onOpenIde) {
      props.onOpenIde()
      return
    }
    localStorage.setItem("voidcode.ideMode", "true")
    window.dispatchEvent(new CustomEvent("voidcode:ide", { detail: { open: true } }))
  }

  const toggle = (path: string) => setOpen(path, !open[path])

  return (
    <>
      <Show when={!props.ideOpen?.()}>
        <div class="mb-2 flex items-center gap-2">
          <button type="button" class="voidcode-inspector__action" onClick={openIde}>
            <Icon name="code" />
            {language.t("voidcode.ide.open")}
          </button>
        </div>
      </Show>
      <TextInput
        value={query()}
        placeholder={language.t("voidcode.inspector.search")}
        aria-label={language.t("voidcode.inspector.search")}
        onInput={(event) => setQuery(event.currentTarget.value)}
      />
      <p class="my-2 text-[12px] text-v2-text-text-faint">
        {language.t("voidcode.inspector.files.count", { count: count() })}
      </p>
      <Show when={tree().length > 0} fallback={<p>{language.t("voidcode.inspector.empty.files")}</p>}>
        <For each={tree()}>
          {(node) => <FileRow node={node} depth={0} open={open} searching={searching()} onToggle={toggle} onSelect={(path) => props.openFile(path)} />}
        </For>
        <Show when={more() > 0}>
          <button type="button" class="voidcode-inspector__action mt-2" onClick={() => setLimit((n) => n + 200)}>
            +{more()}
          </button>
        </Show>
      </Show>
    </>
  )
}

function FileRow(props: {
  node: FileNode
  depth: number
  active?: string
  open: Record<string, boolean>
  searching: boolean
  onToggle: (path: string) => void
  onSelect: (path: string) => void
}) {
  const expanded = () => props.searching || !!props.open[props.node.path]
  return (
    <>
      <button
        type="button"
        class="voidcode-inspector__row w-full"
        data-active={props.active === props.node.path ? "true" : undefined}
        style={{ "padding-inline-start": `${8 + props.depth * 16}px` }}
        onClick={() => {
          if (props.node.directory) {
            props.onToggle(props.node.path)
            return
          }
          void props.onSelect(props.node.path)
        }}
      >
        <Icon name={props.node.directory ? (expanded() ? "folder-open" : "folder") : "file"} />
        <span class="min-w-0 flex-1 truncate text-start text-[13px] leading-[var(--line-height-compact)]">
          {props.node.name}
        </span>
      </button>
      <Show when={props.node.directory && expanded()}>
        <For each={props.node.children}>
          {(child) => <FileRow node={child} depth={props.depth + 1} active={props.active} open={props.open} searching={props.searching} onToggle={props.onToggle} onSelect={props.onSelect} />}
        </For>
      </Show>
    </>
  )
}
