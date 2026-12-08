import type { Browser, Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import {
  FIXTURE_CHART,
  FIXTURE_DELIVERABLES,
  FIXTURE_FLOW,
  FIXTURE_MEASURES,
  FIXTURE_OVERVIEW,
  FIXTURE_REPORT,
  FIXTURE_TODAY,
  stubOrganizationBridge,
} from "../organization/organization-bridge";
import { AGENT_RUNTIME, ORGANIZATION_FOLDER } from "../organization/organization-screen-harness";

/**
 * A window on an FDE folder, every organization screen answered from its committed fixture. The
 * audits open `ORGANIZATION_ROUTES` here: a code folder sends those addresses to its map.
 */
export async function openOrganizationAuditWindow(
  browser: Browser,
  baseURL: string | undefined,
  viewport: { width: number; height: number },
): Promise<Page> {
  const context = await browser.newContext({ baseURL, viewport, bypassCSP: true });
  const page = await context.newPage();
  await installDesktopRailRuntime(page, ORGANIZATION_FOLDER, { fast: [AGENT_RUNTIME], probed: [AGENT_RUNTIME] }, { replaceFixture: true });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW, {
    chart: FIXTURE_CHART,
    report: FIXTURE_REPORT,
    deliverables: FIXTURE_DELIVERABLES,
    measures: FIXTURE_MEASURES,
    flow: FIXTURE_FLOW,
    today: FIXTURE_TODAY,
  });
  await mountDesktopVault(page, "ko");
  return page;
}
