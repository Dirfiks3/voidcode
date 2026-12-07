import { LanguageDescription, type LanguageSupport } from "@codemirror/language"
import { languages } from "@codemirror/language-data"
import { getFilename } from "@opencode/util/path"

/**
 * The CodeMirror language for a file, loaded on demand. `undefined` when no language claims the file name, so the
 * editor shows plain text.
 */
export async function loadLanguage(path: string): Promise<LanguageSupport | undefined> {
  const description = LanguageDescription.matchFilename(languages, getFilename(path))

  if (!description) return undefined

  return description.load()
}
