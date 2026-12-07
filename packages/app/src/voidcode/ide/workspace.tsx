import { For, Show, createMemo, createSignal, onCleanup, type Accessor } from "solid-js"
import { Icon } from "@opencode/ui/icon"
import { TextInput } from "@opencode/ui/text-input"
import { showToast } from "@/shell/notifications/toast"
import { useLanguage } from "@/runtime/i18n/language"
import { buildFileTree, filterTree } from "../inspector/model"
import { highlightInWorker } from "./highlight"
import { languageHint } from "./language"
import "./ide.css"

type Node = ReturnType<typeof buildFileTree>[number]

function label(path: string) {
  return path.split("/").pop() ?? path
}

function Row(props: {
  node: Node
  depth: number
  active?: string
  open: Record<string, boolean>
  searching: boolean
  onToggle: (path: string) => void
  onOpen: (path: string) => void
}) {
  const expanded = () => props.searching || !!props.open[props.node.path]
  return (
    <>
      <button
        type="button"
        class="voidcode-ide2__row"
        data-active={props.active === props.node.path ? "true" : undefined}
        style={{ "padding-inline-start": `${10 + props.depth * 14}px` }}
        onClick={() => {
          if (props.node.directory) {
            props.onToggle(props.node.path)
            return
          }
          props.onOpen(props.node.path)
        }}
        title={props.node.path}
      >
        <Icon name={props.node.directory ? (expanded() ? "folder-open" : "folder") : "file"} />
        <span class="voidcode-ide2__row-name">{props.node.name}</span>
      </button>
      <Show when={props.node.directory && expanded()}>
        <For each={props.node.children}>
          {(child) => <Row node={child} depth={props.depth + 1} active={props.active} open={props.open} searching={props.searching} onToggle={props.onToggle} onOpen={props.onOpen} />}
        </For>
      </Show>
    </>
  )
}

export function IdeWorkspace(props: {
  files: Accessor<string[]>
  readFile: (path: string) => Promise<string | undefined>
  writeFile: (path: string, content: string) => Promise<boolean>
  onClose: () => void
}) {
  const language = useLanguage()
  const [query, setQuery] = createSignal("")
  const [path, setPath] = createSignal<string>()
  const [draft, setDraft] = createSignal("")
  const [source, setSource] = createSignal("")
  const [loading, setLoading] = createSignal(false)
  const [saving, setSaving] = createSignal(false)
  const [html, setHtml] = createSignal("")
  // While the highlight is stale, the textarea shows its own text so typing never waits on the highlighter.
  const [plain, setPlain] = createSignal(false)
  const [cursor, setCursor] = createSignal({ line: 1, col: 1 })
  const [wrap, setWrap] = createSignal(localStorage.getItem("voidcode.ide.wrap") === "true")
  const [fontSize, setFontSize] = createSignal((() => {
    const raw = Number(localStorage.getItem("voidcode.ide.fontSize") ?? "13")
    return raw === 12 || raw === 13 || raw === 14 || raw === 16 ? raw : 13
  })())

  let editor: HTMLTextAreaElement | undefined
  let preview: HTMLPreElement | undefined
  let gutter: HTMLDivElement | undefined
  let highlightTimer: number | undefined
  let highlightGeneration = 0
  let openGeneration = 0

  const MAX_FILES = 1500
  const allFiles = createMemo(() => props.files().filter((p) => !p.startsWith(".git/") && p !== ".git"))
  const filesSafe = createMemo(() => {
    const all = allFiles()
    return all.length > MAX_FILES ? all.slice(0, MAX_FILES) : all
  })
  const truncated = createMemo(() => {
    const total = allFiles().length
    const shown = filesSafe().length
    return total > shown ? total - shown : 0
  })
  const [openDirs, setOpenDirs] = createSignal<Record<string, boolean>>({})
  const toggleDir = (dir: string) => setOpenDirs((prev) => ({ ...prev, [dir]: !prev[dir] }))
  // Search only filters the built tree; rebuilding it on every query keystroke is what made the explorer lag.
  const fullTree = createMemo(() => buildFileTree(filesSafe()))
  const searching = createMemo(() => query().trim().length > 0)
  const tree = createMemo(() => filterTree(fullTree(), query()))
  const count = createMemo(() => filesSafe().length)
  const dirty = createMemo(() => draft() !== source())
  const lineCount = createMemo(() => {
    let n = 1
    const s = draft()
    for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 10) n++
    return n
  })
  const gutterText = createMemo((prev: { n: number; text: string } | undefined) => {
    const n = lineCount()
    if (prev?.n === n) return prev
    if (n > 6000) {
      let out = ""
      for (let i = 1; i <= 6000; i++) {
        out += i
        if (i < 6000) out += "\n"
      }
      return { n, text: out + "\n…" }
    }
    let out = ""
    for (let i = 1; i <= n; i++) {
      out += i
      if (i < n) out += "\n"
    }
    return { n, text: out }
  })
  const currentLang = createMemo(() => (path() ? languageHint(path()!) : "text"))

  let scrollFrame = 0
  const syncScroll = () => {
    if (scrollFrame) return
    scrollFrame = window.requestAnimationFrame(() => {
      scrollFrame = 0
      if (preview) {
        preview.scrollTop = editor?.scrollTop ?? 0
        preview.scrollLeft = editor?.scrollLeft ?? 0
      }
      if (gutter) gutter.scrollTop = editor?.scrollTop ?? 0
    })
  }

  let cursorFrame = 0
  const updateCursor = () => {
    if (cursorFrame) return
    cursorFrame = window.requestAnimationFrame(() => {
      cursorFrame = 0
      if (!editor) return
      const value = editor.value.slice(0, editor.selectionStart ?? 0)
      let line = 1
      let last = 0
      for (let i = 0; i < value.length; i++) {
        if (value.charCodeAt(i) === 10) {
          line++
          last = i + 1
        }
      }
      setCursor({ line, col: value.length - last + 1 })
    })
  }

  const MAX_HIGHLIGHT = 80_000
  const scheduleHighlight = (code: string, file: string, delay: number) => {
    if (highlightTimer) {
      window.clearTimeout(highlightTimer)
      highlightTimer = undefined
    }

    const generation = ++highlightGeneration
    setPlain(true)

    // Very large files stay plain text: a full highlight costs more than it helps.
    if (code.length > MAX_HIGHLIGHT) return

    highlightTimer = window.setTimeout(() => {
      highlightTimer = undefined
      void highlightInWorker(code, file).then((result) => {
        // A newer edit, file or request owns the editor now.
        if (generation !== highlightGeneration) return
        if (path() !== file || draft() !== code) return
        if (result === undefined) return

        setHtml(result)
        setPlain(false)
      })
    }, delay)
  }

  onCleanup(() => {
    if (highlightTimer) window.clearTimeout(highlightTimer)
    highlightGeneration += 1
  })

  const MAX_OPEN = 2_000_000
  const safePath = (file: string) => {
    if (!file) return false
    if (file.startsWith("/") || file.startsWith("\\")) return false
    if (file.split("/").includes("..") || file.split("\\").includes("..")) return false
    return true
  }

  const confirmDiscard = () => {
    if (!dirty()) return true
    return window.confirm(language.t("voidcode.ide.discardConfirm", { file: label(path() ?? "") }))
  }

  const open = async (file: string) => {
    if (!safePath(file)) {
      showToast({ variant: "error", title: language.t("common.requestFailed") })
      return
    }
    if (!confirmDiscard()) return
    const generation = ++openGeneration
    setPath(file)
    setLoading(true)
    const content = await props.readFile(file)
    // A slower read for a file the user already left must not replace the newer one.
    if (generation !== openGeneration) return
    const value = content ?? ""
    if (value.length > MAX_OPEN) {
      setSource("")
      setDraft("")
      setHtml("")
      setPlain(true)
      setLoading(false)
      showToast({ variant: "error", title: language.t("voidcode.ide.fileTooLarge") })
      return
    }
    setSource(value)
    setDraft(value)
    scheduleHighlight(value, file, 0)
    setLoading(false)
    queueMicrotask(() => {
      editor?.focus()
      if (editor) {
        editor.scrollTop = 0
        editor.scrollLeft = 0
      }
      syncScroll()
      updateCursor()
    })
  }

  const close = () => {
    if (!confirmDiscard()) return
    props.onClose()
  }

  const save = async () => {
    const file = path()
    if (!file || saving() || !dirty()) return
    if (!safePath(file)) {
      showToast({ variant: "error", title: language.t("common.requestFailed") })
      return
    }
    setSaving(true)
    const ok = await props.writeFile(file, draft())
    setSaving(false)
    if (!ok) {
      showToast({ variant: "error", title: language.t("common.requestFailed") })
      return
    }
    setSource(draft())
    showToast({ variant: "success", title: language.t("common.save") })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault()
      void save()
      return
    }
    if (event.key === "Tab" && editor) {
      event.preventDefault()
      const start = editor.selectionStart
      const end = editor.selectionEnd
      const value = editor.value
      const next = value.slice(0, start) + "  " + value.slice(end)
      setDraft(next)
      const file = path()
      if (file) scheduleHighlight(next, file, 300)
      queueMicrotask(() => {
        if (!editor) return
        editor.selectionStart = start + 2
        editor.selectionEnd = start + 2
        syncScroll()
        updateCursor()
      })
    }
  }

  const onWindowKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return
    if (event.defaultPrevented) return
    event.preventDefault()
    close()
  }

  if (typeof window !== "undefined") {
    window.addEventListener("keydown", onWindowKeyDown)
    onCleanup(() => window.removeEventListener("keydown", onWindowKeyDown))
  }

  return (
    <div class="voidcode-ide2">
      <div class="voidcode-ide2__topbar">
        <div class="voidcode-ide2__topbar-left">
          <span class="voidcode-ide2__badge">IDE</span>
          <span class="voidcode-ide2__title">{path() ? path() : language.t("voidcode.ide.title")}</span>
          <Show when={dirty()}>
            <span class="voidcode-ide2__dirty">{language.t("voidcode.ide.unsaved")}</span>
          </Show>
        </div>
        <div class="voidcode-ide2__topbar-actions">
          <button
            type="button"
            class="voidcode-ide2__btn"
            aria-pressed={wrap()}
            onClick={() => {
              const next = !wrap()
              setWrap(next)
              localStorage.setItem("voidcode.ide.wrap", String(next))
            }}
          >
            {language.t("voidcode.ide.wrap")}
          </button>
          <button
            type="button"
            class="voidcode-ide2__btn"
            onClick={() => {
              const sizes = [12, 13, 14, 16] as const
              const idx = sizes.indexOf(fontSize() as 12 | 13 | 14 | 16)
              const next = sizes[(idx + 1) % sizes.length] ?? 13
              setFontSize(next)
              localStorage.setItem("voidcode.ide.fontSize", String(next))
            }}
          >
            {language.t("voidcode.ide.fontSize")}: {fontSize()}
          </button>
          <Show when={path()}>
            <button type="button" class="voidcode-ide2__btn" disabled={!dirty() || saving()} onClick={() => void save()}>
              <Icon name="check-small" />
              {saving() ? language.t("common.loading") : language.t("common.save")}
            </button>
          </Show>
          <button type="button" class="voidcode-ide2__btn" onClick={close}>
            <Icon name="close" />
            {language.t("voidcode.ide.close")}
          </button>
        </div>
      </div>

      <div class="voidcode-ide2__body">
        <aside class="voidcode-ide2__sidebar">
          <div class="voidcode-ide2__sidebar-head">
            <span class="voidcode-ide2__sidebar-title">{language.t("voidcode.ide.explorer")}</span>
            <span class="voidcode-ide2__sidebar-count">{language.t("voidcode.inspector.files.count", { count: count() })}{truncated() ? ` (+${truncated()})` : ""}</span>
          </div>
          <div class="voidcode-ide2__search">
            <TextInput
              value={query()}
              placeholder={language.t("voidcode.inspector.search")}
              aria-label={language.t("voidcode.inspector.search")}
              onInput={(event) => setQuery(event.currentTarget.value)}
            />
          </div>
          <div class="voidcode-ide2__tree">
            <Show when={tree().length > 0} fallback={<p class="voidcode-ide2__empty">{language.t("voidcode.ide.noFiles")}</p>}>
              <For each={tree()}>{(node) => <Row node={node} depth={0} active={path()} open={openDirs()} searching={searching()} onToggle={toggleDir} onOpen={(file) => void open(file)} />}</For>
            </Show>
          </div>
        </aside>

        <section class="voidcode-ide2__main">
          <div class="voidcode-ide2__tabs">
            <div class="voidcode-ide2__tab" data-active={path() ? "true" : undefined}>
              <Icon name="file" />
              <span class="voidcode-ide2__tab-name">{path() ? label(path()!) : language.t("voidcode.ide.noFile")}</span>
              <Show when={dirty()}><span class="voidcode-ide2__tab-dot">●</span></Show>
            </div>
          </div>

          <Show
            when={path()}
            fallback={
              <div class="voidcode-ide2__welcome">
                <div class="voidcode-ide2__welcome-title">{language.t("voidcode.ide.welcomeTitle")}</div>
                <div class="voidcode-ide2__welcome-text">{language.t("voidcode.ide.welcomeText")}</div>
                <div class="voidcode-ide2__welcome-hint">{language.t("voidcode.ide.welcomeHint")}</div>
              </div>
            }
          >
            <div class="voidcode-ide2__editor-wrap" data-wrap={wrap() ? "true" : undefined}>
              <Show when={!loading()} fallback={<div class="voidcode-ide2__loading">{language.t("common.loading")}</div>}>
                <div class="voidcode-ide2__gutter" ref={gutter} aria-hidden="true">
                  <pre class="voidcode-ide2__gutter-text" style={{ "font-size": `${fontSize()}px` }}>{gutterText().text}</pre>
                </div>
                <div class="voidcode-ide2__editor" data-plain={plain() ? "true" : undefined}>
                  <pre class="voidcode-ide2__highlight" ref={preview} aria-hidden="true" style={{ "font-size": `${fontSize()}px`, "white-space": wrap() ? "pre-wrap" : "pre" }}>
                    <code innerHTML={html() || "&nbsp;"} />
                  </pre>
                  <textarea
                    ref={editor}
                    class="voidcode-ide2__textarea"
                    value={draft()}
                    spellcheck={false}
                    autocomplete="off"
                    autocorrect="off"
                    autocapitalize="off"
                    wrap={wrap() ? "soft" : "off"}
                    style={{ "font-size": `${fontSize()}px`, "white-space": wrap() ? "pre-wrap" : "pre" }}
                    onInput={(e) => {
                      const value = e.currentTarget.value
                      setDraft(value)
                      const file = path()
                      if (file) scheduleHighlight(value, file, 300)
                      syncScroll()
                      updateCursor()
                    }}
                    onScroll={syncScroll}
                    onKeyDown={onKeyDown}
                    onClick={updateCursor}
                    onKeyUp={updateCursor}
                    onSelect={updateCursor}
                  />
                </div>
              </Show>
            </div>
            <div class="voidcode-ide2__statusbar">
              <span>{path()}</span>
              <span class="voidcode-ide2__status-right">
                <span>{currentLang()}</span>
                <span>{language.t("voidcode.ide.cursor", { line: cursor().line, col: cursor().col })}</span>
                <span>{dirty() ? language.t("voidcode.ide.modified") : language.t("voidcode.ide.saved")}</span>
              </span>
            </div>
          </Show>
        </section>
      </div>
    </div>
  )
}
