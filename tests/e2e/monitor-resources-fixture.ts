import type { Page } from "@playwright/test";

import type { LoadGroup, LoadRead, LoadTool, PortRow, SessionLoad } from "../../src/shared/lib/work-status/tauri-work-status";

import { FIVE, monitorWorld, type SampleSession } from "./monitor-sessions-fixture";
import { openWorkStatus, type OpenOptions } from "./work-status-bridge";

const GB = 1024 ** 3;

type KindFixture = readonly [tool: LoadTool, count: number, gb: number, cores: number];

/** A session's programs; its own figure is their sum. */
function programs(...kinds: KindFixture[]): SessionLoad {
  const groups: LoadGroup[] = kinds.map(([tool, count, gb, cpuCores]) => ({ tool, count, memoryBytes: gb * GB, cpuCores }));
  return {
    memoryBytes: groups.reduce((sum, group) => sum + group.memoryBytes, 0),
    cpuCores: groups.reduce((sum, group) => sum + (group.cpuCores ?? 0), 0),
    commands: [], groups,
    stepCpuCores: null,
  };
}

const minutesAgo = (minutes: number) => Math.floor(Date.now() / 1000) - minutes * 60;

/** A server on one port, its program running for as many minutes as `minutes`; `null`: macOS did not say. */
const server = (port: number, holder: PortRow["holder"], minutes: number | null, patch: Partial<PortRow>): PortRow => ({
  ports: [port], holder, isAirplay: false, isServer: holder.kind !== "macos" && (holder.kind !== "outside" || (patch.name ?? null) === null || patch.script != null), tool: "node", name: null, app: null, script: null, folder: [], worktreeId: null, startedAt: minutes === null ? null : minutesAgo(minutes), memoryBytes: null, stopPid: null, ...patch,
});
export const sessionPort = (port: number, pid: number, stopPid: number | null, patch: Partial<PortRow> = {}): PortRow =>
  server(port, { kind: "session", pid }, 41, { folder: [`sample-${pid}`], memoryBytes: 0.4 * GB, stopPid, ...patch });
export const outsidePort = (port: number, name: string | null, patch: Partial<PortRow> = {}): PortRow =>
  server(port, { kind: "outside" }, 3, { tool: name === null ? "node" : "other", name, ...patch });

export const PORTS: PortRow[] = [
  sessionPort(3000, 502, 11),
  outsidePort(5000, "ControlCenter"),
  sessionPort(5173, 504, 12),
  outsidePort(6768, "Sample Editor"),
  outsidePort(11434, "Sample Models"),
];

const HOUR = 60;
const agentOutside = (port: number, folder: string, minutes: number) => server(port, { kind: "outsideAgent" }, minutes, { script: "vite.js", folder: [folder] });
const apps = (): PortRow[] => [
  server(5000, { kind: "macos" }, 50 * HOUR, { ports: [5000, 7000], tool: "other", name: "AirPlay Receiver" }),
  outsidePort(11434, "Ollama", { startedAt: minutesAgo(30 * HOUR) }),
];
const builtFolder = (ports: number[], folder: string, minutes: number) =>
  outsidePort(ports[0]!, null, { ports, script: "serve-built-folder.mjs", folder: [folder], startedAt: minutesAgo(minutes) });
const leftRunning = (): PortRow[] => [
  builtFolder([3110, 3111], "needs-context", 137),
  outsidePort(3247, null, { script: "vite.js", folder: ["walk-map-canvas"], startedAt: minutesAgo(120) }),
  builtFolder([3576, 3577], "base", 175),
];

/** One of every kind of row. */
export const everyKind = (): PortRow[] => [
  sessionPort(5173, 504, 12, { script: "vite.js", folder: ["main-5"] }),
  agentOutside(3000, "storefront", 68),
  ...leftRunning(),
  ...apps(),
];

/** Three servers of sessions, one of them on two ports. */
export const sessionServers = (): PortRow[] => [
  sessionPort(5173, 504, 12, { script: "vite.js", folder: ["main-5"] }),
  sessionPort(5174, 504, 13, { script: "vite.js", folder: ["main-5", "web"], startedAt: minutesAgo(12) }),
  sessionPort(4400, 502, 14, { ports: [4400, 24678], script: "vite.js", folder: ["docs-site"], startedAt: minutesAgo(6) }),
  agentOutside(3000, "storefront", 68),
  ...leftRunning(),
  ...apps(),
];

/** Names as long as they come, and one row of eleven ports. */
export const longestNames = (): PortRow[] => [
  sessionPort(5173, 502, 12, { script: "serve-storefront-admin-preview.mjs", folder: ["feature-checkout-address-autocomplete-v2", "storefront-admin-console-preview"] }),
  sessionPort(5174, 502, 13, { script: "serve-storefront-admin-preview.mjs", folder: ["feature-checkout-address-autocomplete-v3", "storefront-admin-console-preview"], startedAt: minutesAgo(0) }),
  { ...agentOutside(3000, "storefront", 24 * HOUR - 1), script: null },
  outsidePort(8080, null, { ports: Array.from({ length: 11 }, (_, index) => 8080 + index), script: "serve-static-folder-with-cache-headers.mjs", folder: ["needs-context"], startedAt: minutesAgo(137) }),
  outsidePort(9229, null),
  outsidePort(49152, null, { tool: "python", folder: ["base"], startedAt: minutesAgo(26 * 24 * HOUR) }),
  outsidePort(4999, "Sample Program With A Name Of Forty Chars", { startedAt: null }),
];

const OUTSIDE = [["Sample Models", 2, 6.1, 0.02], ["Sample Editor", 14, 3.8, 0.31], ["Sample Browser", 21, 2.9, 0.12], ["Sample Notes", 3, 1.2, 0.01], ["ControlCenter", 1, 0.1, 0.03]] as const;
const SMALLER = Array.from({ length: 14 }, (_, index) => [`Sample Helper ${index + 1}`, 1, 0.09, 0.01] as const);

/** This computer calm: one session at a build, 2.6 of 18 cores. */
export const CALM: LoadRead = {
  status: "read",
  sessions: {
    501: programs(["node", 10, 0.5, 0.01], ["agent", 1, 0.27, 0.02], ["git", 4, 0.03, 0]),
    502: programs(["rust", 1, 0.9, 0.6], ["node", 26, 0.8, 0.2], ["agent", 2, 0.45, 0.1], ["other", 28, 0.05, 0]),
    503: programs(["node", 11, 0.5, 0.01], ["agent", 1, 0.26, 0.01], ["git", 5, 0.04, 0]),
    504: programs(["node", 11, 0.6, 0.03], ["agent", 1, 0.26, 0.01], ["other", 14, 0.04, 0]),
    505: programs(["node", 9, 0.4, 0.01], ["agent", 1, 0.3, 0.01]),
  },
  mac: { memoryUsedBytes: 31 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 2.6, coreCount: 18, gpuPercent: 9, loadAverage1: 3.2},
  ports: PORTS,
  outsidePrograms: { programs: [...OUTSIDE, ...SMALLER].map(([name, count, gb, cpuCores]) => ({ name, app: null, plain: null, count, memoryBytes: gb * GB, cpuCores })), rest: null, agents: [] },
  weights: [],
};

/** Two sessions at 6.8 and 7.2 cores: loaded, not overloaded. */
export const LOADED: LoadRead = {
  ...CALM,
  sessions: {
    ...CALM.sessions,
    501: programs(["node", 15, 1.9, 6.7], ["agent", 1, 0.35, 0.1], ["git", 66, 0.05, 0]),
    502: programs(["node", 18, 2.1, 4.1], ["rust", 9, 1.2, 3], ["agent", 2, 0.45, 0.1], ["other", 25, 0.05, 0]),
  },
  mac: { ...CALM.mac!, memoryUsedBytes: 34 * GB, cpuCores: 14.4, loadAverage1: 14},
};

/** Twelve sessions, two of them with next to nothing. */
export const TWELVE_LOADED: LoadRead = {
  ...LOADED,
  sessions: {
    ...LOADED.sessions,
    506: programs(["node", 7, 0.6, 0.4], ["agent", 1, 0.3, 0.02]),
    507: programs(["rust", 3, 1.4, 0], ["agent", 1, 0.4, 0]),
    508: programs(["node", 4, 0.3, 0.05], ["agent", 1, 0.3, 0]),
    509: programs(["agent", 1, 0.2, 0]),
    510: programs(["agent", 1, 0.05, 0]),
    511: programs(["node", 12, 0.8, 0.02], ["agent", 1, 0.3, 0]),
    512: programs(["agent", 1, 0.06, 0]),
  },
};

export const withLoad = (load: LoadRead, patch: Partial<LoadRead>): LoadRead => ({ ...load, ...patch });

/** The panel's second list; it opens on the first, of sessions and programs. */
export const openPorts = async (page: Page) => {
  await page.getByTestId("monitor-computer-tab").getByRole("radio").nth(1).click();
  await page.getByTestId("monitor-ports").waitFor();
};

export async function openResources(page: Page, load: LoadRead, options: OpenOptions & { samples?: readonly SampleSession[]; list?: "who" | "ports" } = {}) {
  const { samples = FIVE, list = "ports", ...rest } = options;
  const world = monitorWorld(Date.now(), samples);
  await openWorkStatus(page, world.rows, world.activity, { width: 1440, height: 900, sessions: world.sessions, load, view: "resources", ...rest });
  await page.getByTestId("monitor-programs").waitFor();
  if (list === "ports") await openPorts(page);
  // The disk's answer comes after the ports and settles how far down they stand.
  await page.getByTestId("monitor-disk-pending").waitFor({ state: "detached" });
}
