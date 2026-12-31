import { expect, type Page } from "@playwright/test";

import { DESKTOP_VAULT_ROOT, installDesktopRailRuntime, storefrontSampleFiles } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { openMapOnApp } from "../map/open-map-on-app";
import { shopTickets } from "./shop-tickets";
import { countedOver, ticketFakes, type PlantedTickets } from "./ticket-fakes";

interface OpenedWith {
  locale?: "en" | "ja" | "ko" | "zh";
  /** The folder that is open; the bar shows its last name. */
  root?: string;
}

/** Opens Tickets over the sample shop at the query `search`, with what `change` makes of its tickets. */
export async function openTickets(page: Page, search = "", change: (planted: PlantedTickets) => void = () => {}, width = 1440, { locale = "en", root = DESKTOP_VAULT_ROOT }: OpenedWith = {}) {
  await page.setViewportSize({ width, height: 900 });
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true, vaultPick: root, folders: { [root]: storefrontSampleFiles() } });
  const planted = shopTickets(Date.now());
  change(planted);
  const tickets = ticketFakes(countedOver(planted, storefrontSampleFiles()));
  await fakeOperations(page, tickets.fakes);
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.goto(`/${locale}/tickets/${search}`);
  await expect(page.getByTestId("tickets")).toBeVisible();
  // The launch cover holds the page inert while it names a slow opening, so a row under it takes no focus yet.
  await expect(page.getByTestId("cold-start-cover")).toHaveCount(0);
  return tickets;
}
