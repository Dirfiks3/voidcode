import { render } from "solid-js/web"
import { LanguageProvider } from "../src/runtime/i18n/language"
import { ThinkdereWidget } from "../src/voidcode/inspector/thinkdere"

/** The session screen mounts the companion without the route-level Models provider. */
export function mountThinkdere() {
  const host = document.createElement("div")
  host.dataset.testid = "thinkdere-fixture"
  document.body.appendChild(host)

  render(
    () => (
      <LanguageProvider locale="en">
        <ThinkdereWidget sessionID={() => undefined} server={() => undefined} />
      </LanguageProvider>
    ),
    host,
  )
}
