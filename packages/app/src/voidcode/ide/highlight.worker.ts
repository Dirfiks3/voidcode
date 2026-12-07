/// <reference lib="webworker" />

import { codeToHtml, isSupportedLanguage, type Theme } from "@pierre/highlights"
import { languageHint } from "./language"

const theme = {
  name: "OpenCode",
  appearance: "dark",
  cssVariables: { prefix: "--" },
  style: {
    "editor.background": "color-background-stronger",
    "editor.foreground": "text-base",
    syntax: {
      attribute: "syntax-property",
      boolean: "syntax-constant",
      comment: "syntax-comment",
      constant: "syntax-constant",
      constructor: "syntax-type",
      "diff.minus": "syntax-diff-delete",
      "diff.plus": "syntax-diff-add",
      embedded: "text-base",
      emphasis: "text-base",
      enum: "syntax-type",
      foreground: "text-base",
      function: "syntax-primitive",
      keyword: "syntax-keyword",
      "keyword.import": "syntax-keyword",
      link: "text-strong",
      module: "syntax-info",
      number: "syntax-constant",
      operator: "syntax-operator",
      parameter: "syntax-variable",
      preprocessor: "syntax-keyword",
      property: "syntax-property",
      punctuation: "text-muted",
      "punctuation.bracket": "text-muted",
      "punctuation.definition": "text-muted",
      "punctuation.delimiter": "text-muted",
      "punctuation.list": "text-muted",
      "punctuation.special": "syntax-keyword",
      regexp: "syntax-string",
      storage: "syntax-keyword",
      "storage.modifier": "syntax-keyword",
      string: "syntax-string",
      "string.escape": "syntax-constant",
      "string.regexp": "syntax-string",
      "string.special": "syntax-string",
      "string.special.symbol": "syntax-string",
      symbol: "syntax-constant",
      tag: "syntax-keyword",
      "tag.attribute": "syntax-property",
      "tag.delimiter": "text-muted",
      text: "text-base",
      type: "syntax-type",
      "type.builtin": "syntax-type",
      variable: "syntax-variable",
      "variable.builtin": "syntax-constant",
      "variable.member": "syntax-property",
      "variable.parameter": "syntax-variable",
    },
  },
} satisfies Theme

const decoder = new TextDecoder()

type Request = { id: number; code: string; path: string }
type Response = { id: number; html: string }

function escapeHtml(code: string) {
  return code.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
}

function highlight(code: string, path: string) {
  const hint = languageHint(path)
  const lang = isSupportedLanguage(hint) ? hint : "text"
  const html = codeToHtml(code, { lang, theme })
  const text = html instanceof Uint8Array ? decoder.decode(html) : String(html)
  // Keep only the inner code fragment so the editor controls layout.
  const match = text.match(/<code[^>]*>([\s\S]*)<\/code>/)

  return match ? match[1]! : text
}

self.onmessage = (event: MessageEvent<Request>) => {
  const { id, code, path } = event.data

  try {
    const response: Response = { id, html: highlight(code, path) }
    self.postMessage(response)
  } catch {
    const response: Response = { id, html: escapeHtml(code) }
    self.postMessage(response)
  }
}
