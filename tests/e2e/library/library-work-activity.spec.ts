import { expect, test } from "@playwright/test";

import { openLibraryWorkScenario } from "../library-work-harness";
import { waitForAnimationsDone } from "../settle";

test.describe("Library live work activity", () => {
  test("visualizes a real ACP read, permission wait, and observed file revision", async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });
    const harness = await openLibraryWorkScenario(page);

    /* The overview is the home: it is on screen with nothing chosen, and choosing a document replaces it. */
    const overview = page.getByTestId("sources-overview");
    await expect(overview).toBeVisible();

    await harness.read(page);
    await expect(page.getByTestId("acp-chat-tool-target")).toContainText("sources/architecture.docx");
    await expect(page.getByTestId("library-work-current")).toHaveAttribute("data-work-kind", "read");

    /*
     * A file the panel names opens in the reader in the overview's place. With the dock open at this
     * width the index has folded itself, so Escape is the way back.
     */
    await overview.getByTestId("sources-panel-file").first().click();
    await expect(overview).toHaveCount(0);
    await expect(page.getByTestId("library-page")).toHaveAttribute("data-library-state", "source");
    const index = page.getByTestId("library-index");
    await expect(index).toHaveAttribute("data-index-folded", "true");
    // Folded means not drawn: once the fold settles, no row is left partly showing at the edge.
    await waitForAnimationsDone(index);
    expect(await index.evaluate((column) => {
      const edge = column.getBoundingClientRect();
      const rows = [...column.querySelectorAll("button, a, [role='option']")].map((row) => row.getBoundingClientRect());
      return {
        width: edge.width,
        rowsShowing: rows.filter((row) => row.width > 0 && row.right > edge.left && row.left < edge.right).length,
        opacity: getComputedStyle(column.firstElementChild!).opacity,
      };
    })).toEqual({ width: 0, rowsShowing: 0, opacity: "0" });
    // The folded index takes its rows with it, so the header holds the places instead.
    await expect(page.getByTestId("library-place-sources")).toHaveAttribute("aria-checked", "true");
    await expect(page.getByTestId("library-place-wiki")).toHaveAttribute("aria-checked", "false");
    await page.keyboard.press("Escape");
    await expect(overview).toBeVisible();

    await harness.wait(page);
    await expect(page.getByTestId("acp-permission-card")).toBeVisible();
    await expect(page.getByTestId("library-work-current")).toHaveAttribute("data-work-kind", "waiting");
    await expect(page.getByTestId("library-work-current")).toHaveAttribute("data-work-phase", "active");

    /*
     * Permission belongs to the conversation, and nothing blocks it: the overview is the pane
     * rather than a modal over it, so the card is reachable where it stands.
     */
    await page.getByTestId("acp-permission-allow").click();
    await harness.write(page);
    await expect.poll(async () => (await harness.snapshot(page)).writes.some((write) => write.relativePath === "wiki/architecture.md")).toBe(true);
    await page.getByTestId("library-work-history-toggle").click();
    await expect(page.getByTestId("library-work-recent")).toContainText("Wiki page changed");
    await page.getByTestId("library-work-history-toggle").click();
    await expect(page.getByTestId("library-work-current")).toHaveAttribute("data-work-kind", "write");
    // The line says what changed and names the page by its title; the address is its description.
    await expect(page.getByTestId("library-work-current").getByRole("status")).toHaveText("Wiki page changed");
    await expect(page.getByTestId("library-work-target")).toHaveText("Architecture evidence");
    await expect(page.getByTestId("library-work-target")).toHaveAccessibleDescription("wiki/architecture");
    await expect(page.getByTestId("library-work-current")).toHaveAttribute("data-work-phase", "complete");
    await harness.finish(page);
    await expect(page.getByTestId("acp-chat-panel")).toHaveAttribute("data-acp-status", "ready");
    await page.getByRole("button", { name: "Close conversation" }).click();
    await page.getByTestId("library-work-history-toggle").click();
    await page.getByRole("button", { name: "Wiki page changed · Architecture evidence", exact: true }).focus();
    await expect(page.getByRole("button", { name: "Wiki page changed · Architecture evidence", exact: true })).toBeFocused();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("library-page")).toHaveAttribute("data-library-state", "wiki");
    // A wiki page open: still one Conversation control and one Questions control, both in the header.
    await expect(page.getByTestId("library-open-conversation")).toHaveCount(1);
    await expect(page.getByTestId("library-questions-open")).toHaveCount(1);
    expect(consoleErrors, consoleErrors.join("\n")).toEqual([]);
  });

  test("rejected unknown target never becomes a saved-file receipt", async ({ page }) => {
    const harness = await openLibraryWorkScenario(page, { scenario: "failed-unknown-target" });
    await harness.read(page);
    await harness.wait(page);
    await expect(page.getByTestId("acp-permission-card")).toBeVisible();
    await expect(page.getByTestId("library-work-current")).toHaveAttribute("data-work-kind", "waiting");

    await page.getByTestId("acp-permission-reject").click();
    await expect.poll(async () => (await harness.snapshot(page)).writes.length).toBe(0);
    await harness.finish(page);
    await page.getByTestId("library-work-history-toggle").click();
    await expect(page.getByTestId("library-work-recent")).not.toContainText("Wiki page changed");
    await page.getByTestId("library-work-history-toggle").click();
    await expect(page.getByTestId("library-work-current")).toHaveAttribute("data-work-kind", "error");
    await expect(page.getByTestId("library-work-current")).toHaveAttribute("data-work-phase", "complete");
  });
});
