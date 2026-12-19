import { cleanup, render, screen } from "@testing-library/react";
import { IntlProvider } from "use-intl";
import { afterEach, expect, it } from "vitest";
import enMessages from "../../../../../messages/en.json";
import type { Project } from "@/entities/project";
import { ProjectRecords } from "./ProjectRecords";

const project: Project = {
  slug: "shop", name: "Shop", description: "", tags: [], stack: [], links: [], dependencies: [], screenshots: [],
  timeline: { startedAt: new Date("2026-03-01T00:00:00.000Z"), launchedAt: new Date("2026-12-19T00:00:00.000Z") },
  createdAt: new Date("2026-01-01T00:00:00.000Z"), updatedAt: new Date("2026-01-01T00:00:00.000Z"),
};

/** Runs in a process of its own (`forkedDomFiles`), where a changed time zone reaches the dates. */
const before = process.env.TZ;
afterEach(() => {
  cleanup();
  process.env.TZ = before;
});

it.each(["America/Los_Angeles", "UTC", "Asia/Seoul"])("shows the written start and launch days in %s", (zone) => {
  process.env.TZ = zone;
  render(<IntlProvider locale="en" messages={enMessages}><ProjectRecords project={project} /></IntlProvider>);
  expect(screen.getByText("2026.03.01")).toBeInTheDocument();
  expect(screen.getByText("2026.12.19")).toBeInTheDocument();
});
