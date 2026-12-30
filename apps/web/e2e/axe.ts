import AxeBuilder from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

/** Fails when axe finds a critical or serious problem on the page. */
export async function expectNoSeriousAxe(page: Page) {
  // Entrances start at opacity 0, so axe must sample the settled state. The moving background never ends and is not waited for.
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState === "finished" || a.playState === "idle" || a.effect?.getComputedTiming().iterations === Infinity),
  );
  const results = await new AxeBuilder({ page }).analyze();
  const blocking = results.violations.filter(
    (v) => v.impact === "critical" || v.impact === "serious",
  );
  if (blocking.length) {
    console.log(
      "AXE_BLOCKING_DETAIL",
      JSON.stringify(
        blocking.flatMap((v) =>
          v.nodes.map((n) => ({
            id: v.id,
            html: n.html.slice(0, 160),
            data: n.any?.[0]?.data ?? null,
          })),
        ),
        null,
        2,
      ),
    );
  }
  expect(
    blocking.map((v) => `${v.id}: ${v.help} (${v.nodes.length} node(s))`),
  ).toEqual([]);
}
