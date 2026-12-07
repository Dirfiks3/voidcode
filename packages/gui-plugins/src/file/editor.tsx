import { createSignal, onCleanup, onMount, Show } from "solid-js"
import { EditorState, StateEffect } from "@codemirror/state"
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  rectangularSelection,
} from "@codemirror/view"
import { defaultKeymap, history, historyKeymap, indentWithTab } from "@codemirror/commands"
import { highlightSelectionMatches, search, searchKeymap } from "@codemirror/search"
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from "@codemirror/language"
import { tags } from "@lezer/highlight"
import { createKeyed, usePlugin } from "@opencode/plugin/gui"
import { Icon } from "@opencode/ui/icon"
import { loadLanguage } from "./editor-language"

const theme = EditorView.theme({
  "&": {
    height: "100%",
    color: "var(--v2-text-text-base)",
    backgroundColor: "var(--color-background-stronger)",
    fontSize: "13px",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--font-family-mono)",
    lineHeight: "1.5",
    overflow: "auto",
  },
  ".cm-content": {
    caretColor: "var(--v2-text-text-base)",
    padding: "8px 0",
  },
  ".cm-gutters": {
    backgroundColor: "var(--color-background-stronger)",
    color: "var(--v2-text-text-faint)",
    border: "none",
  },
  ".cm-activeLineGutter": {
    backgroundColor: "transparent",
    color: "var(--v2-text-text-base)",
  },
  ".cm-activeLine": {
    backgroundColor: "color-mix(in oklch, var(--v2-text-text-base) 5%, transparent)",
  },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, .cm-content ::selection": {
    backgroundColor: "color-mix(in oklch, var(--v2-text-text-base) 20%, transparent)",
  },
  ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--v2-text-text-base)" },
  ".cm-selectionMatch": {
    backgroundColor: "color-mix(in oklch, var(--syntax-keyword) 25%, transparent)",
  },
  ".cm-searchMatch": {
    backgroundColor: "color-mix(in oklch, var(--syntax-warning) 30%, transparent)",
    outline: "1px solid var(--syntax-warning)",
  },
  ".cm-searchMatch.cm-searchMatch-selected": {
    backgroundColor: "color-mix(in oklch, var(--syntax-warning) 50%, transparent)",
  },
  ".cm-matchingBracket": {
    backgroundColor: "color-mix(in oklch, var(--syntax-keyword) 20%, transparent)",
    outline: "1px solid var(--syntax-keyword)",
  },
  ".cm-foldGutter span": { color: "var(--v2-text-text-faint)" },
  ".cm-panels": {
    backgroundColor: "var(--color-background-stronger)",
    color: "var(--v2-text-text-base)",
    borderBottom: "1px solid var(--v2-border-border-muted)",
  },
  ".cm-panels.cm-panels-top": { borderBottom: "1px solid var(--v2-border-border-muted)" },
  ".cm-search": { fontFamily: "var(--font-family-mono)", fontSize: "12px" },
  ".cm-textfield": {
    backgroundColor: "var(--v2-background-bg-layer-01)",
    color: "var(--v2-text-text-base)",
    border: "1px solid var(--v2-border-border-muted)",
    borderRadius: "4px",
  },
  ".cm-button": {
    backgroundColor: "var(--v2-background-bg-layer-01)",
    backgroundImage: "none",
    color: "var(--v2-text-text-base)",
    border: "1px solid var(--v2-border-border-muted)",
    borderRadius: "4px",
  },
  ".cm-tooltip": {
    backgroundColor: "var(--v2-background-bg-layer-01)",
    color: "var(--v2-text-text-base)",
    border: "1px solid var(--v2-border-border-muted)",
  },
  ".cm-placeholder": { color: "var(--v2-text-text-faint)" },
})

const highlight = HighlightStyle.define([
  { tag: tags.comment, color: "var(--syntax-comment)", fontStyle: "italic" },
  { tag: [tags.keyword, tags.modifier, tags.operatorKeyword], color: "var(--syntax-keyword)" },
  { tag: [tags.string, tags.special(tags.string)], color: "var(--syntax-string)" },
  { tag: [tags.number, tags.bool, tags.null], color: "var(--syntax-constant)" },
  { tag: [tags.typeName, tags.className, tags.namespace], color: "var(--syntax-type)" },
  { tag: [tags.function(tags.variableName), tags.definition(tags.variableName)], color: "var(--syntax-primitive)" },
  { tag: [tags.propertyName, tags.attributeName], color: "var(--syntax-property)" },
  { tag: tags.variableName, color: "var(--syntax-variable)" },
  { tag: [tags.operator, tags.punctuation, tags.bracket, tags.separator], color: "var(--syntax-punctuation)" },
  { tag: tags.regexp, color: "var(--syntax-regexp)" },
  { tag: [tags.tagName, tags.angleBracket], color: "var(--syntax-keyword)" },
  { tag: tags.heading, color: "var(--syntax-type)", fontWeight: "bold" },
  { tag: [tags.link, tags.url], color: "var(--syntax-info)", textDecoration: "underline" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: tags.strong, fontWeight: "bold" },
  { tag: tags.invalid, color: "var(--syntax-critical)" },
])

/**
 * A CodeMirror 6 editor for one workspace file. Saves go through `onSave`; content the host rereads is folded in while
 * the editor is clean, and offered as a reload once the user has typed.
 */
export default function CodeEditor(props: {
  path: string
  value: () => string
  onSave: (content: string) => Promise<boolean>
  onDirtyChange?: (dirty: boolean) => void
  onSavingChange?: (saving: boolean) => void
  onExternalChange?: (external: boolean) => void
  registerSave?: (save: () => Promise<boolean>) => void
}) {
  const ctx = usePlugin()
  let host: HTMLDivElement | undefined
  let view: EditorView | undefined
  let saved = ""
  const [mounted, setMounted] = createSignal(false)
  const [dirty, setDirty] = createSignal(false)
  const [external, setExternal] = createSignal(false)
  const [saving, setSaving] = createSignal(false)

  const text = () => view?.state.doc.toString() ?? saved

  const setDirtyState = (value: boolean) => {
    if (dirty() === value) return
    setDirty(value)
    props.onDirtyChange?.(value)
  }

  const syncDirty = () => setDirtyState(text() !== saved)

  const setExternalState = (value: boolean) => {
    if (external() === value) return
    setExternal(value)
    props.onExternalChange?.(value)
  }

  const save = async () => {
    if (!view || saving()) return false
    const content = view.state.doc.toString()

    setSaving(true)
    props.onSavingChange?.(true)

    let ok = false

    try {
      ok = await props.onSave(content)
    } finally {
      setSaving(false)
      props.onSavingChange?.(false)
    }

    if (!ok) return false

    saved = content
    setExternalState(false)
    syncDirty()

    return true
  }

  const start = (path: string) => {
    view?.destroy()
    saved = props.value()
    setDirtyState(false)
    setExternalState(false)

    const state = EditorState.create({
      doc: saved,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightSpecialChars(),
        history(),
        drawSelection(),
        dropCursor(),
        EditorState.allowMultipleSelections.of(true),
        indentOnInput(),
        bracketMatching(),
        foldGutter(),
        highlightActiveLine(),
        highlightSelectionMatches(),
        rectangularSelection(),
        crosshairCursor(),
        search({ top: true }),
        keymap.of([
          ...defaultKeymap,
          ...searchKeymap,
          ...historyKeymap,
          ...foldKeymap,
          {
            key: "Mod-s",
            preventDefault: true,
            run: () => {
              void save()

              return true
            },
          },
          indentWithTab,
        ]),
        EditorView.lineWrapping,
        theme,
        syntaxHighlighting(highlight),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged) return
          syncDirty()
        }),
      ],
    })

    const owned = new EditorView({ state, parent: host })
    view = owned

    void loadLanguage(path).then((language) => {
      if (!language || view !== owned) return
      owned.dispatch({ effects: StateEffect.appendConfig.of(language) })
    })

    owned.focus()
  }

  const handleIncoming = (incoming: string) => {
    if (!view) return

    const current = view.state.doc.toString()

    if (incoming === saved) return

    if (incoming === current) {
      saved = incoming
      setExternalState(false)
      syncDirty()

      return
    }

    if (dirty()) {
      setExternalState(true)

      return
    }

    saved = incoming
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: incoming } })
    setExternalState(false)
    syncDirty()
  }

  const reload = () => {
    if (!view) return

    const incoming = props.value()
    saved = incoming
    view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: incoming } })
    setExternalState(false)
    syncDirty()
  }

  onMount(() => {
    props.registerSave?.(save)
    start(props.path)
    setMounted(true)
  })

  // A different file in the same tab starts from that file's text.
  createKeyed(
    () => props.path,
    (path) => {
      if (!view) return
      start(path)
    },
    { equals: (previous, next) => previous === next },
  )

  // A reread from the host, for example after an agent edit. Never clobber text the user typed.
  createKeyed(
    () => (mounted() ? props.value() : undefined),
    (incoming) => handleIncoming(incoming),
  )

  onCleanup(() => {
    view?.destroy()
    view = undefined
  })

  return (
    <div data-slot="editor-shell">
      <Show when={external()}>
        <div data-slot="editor-notice">
          <span>{ctx.t("edit.changedOnDisk")}</span>
          <button type="button" data-slot="editor-notice-action" onClick={reload}>
            <Icon name="outline-rotate-clockwise" size="small" />
            {ctx.t("edit.reload")}
          </button>
        </div>
      </Show>
      <div ref={host} data-slot="editor" />
      <Show when={dirty() || saving()}>
        <div data-slot="editor-status">{saving() ? ctx.t("edit.saving") : ctx.t("edit.unsaved")}</div>
      </Show>
    </div>
  )
}
