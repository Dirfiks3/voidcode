import { expect, sourceURL, story } from "../../stories/playwright/story"

const fixture = sourceURL(new URL("./thinkdere.fixture.tsx", import.meta.url))

story("renders the companion without a Models context provider", async ({ mount, page }) => {
  // Any story loads the app styles; the fixture mounts the real widget beside it.
  await mount("ui-line-comment--editor")
  await page.evaluate(async (url) => {
    const { mountThinkdere } = await import(url)
    mountThinkdere()
  }, fixture)

  await expect(page.getByTestId("thinkdere-fixture").locator('[data-slot="voidcode-thinkdere"]')).toBeVisible()
})
