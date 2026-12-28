// The tickets of the look's folder, answered by the fakes the e2e specs use.
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { loadDesktopHarness } from "../../lib/desktop-app/open-folder-in-app.mjs";

const E2E = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../tests/e2e");
/** A JSON file of `PlantedTickets` to show instead of the shop's own. */
export const TICKETS_ENV = "UI_LOOK_TICKETS";

const load = (relative) => import(pathToFileURL(path.join(E2E, relative)).href);

/** Plants the tickets on `page`, over the faked runtime and as told of the map in `files`, for its next load on. */
export async function fakeTickets(page, files) {
  await loadDesktopHarness();
  const [{ fakeOperations }, { countedOver, ticketFakes }, { shopTickets }] = await Promise.all([load("fake-operations.ts"), load("tickets/ticket-fakes.ts"), load("tickets/shop-tickets.ts")]);
  const planted = process.env[TICKETS_ENV] ? JSON.parse(readFileSync(process.env[TICKETS_ENV], "utf8")) : shopTickets(Date.now());
  await fakeOperations(page, ticketFakes(countedOver(planted, files)).fakes);
}
