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
    groups,
    stepCpuCores: null,
  };
}

export const sessionPort = (port: number, pid: number, offerId: number | null, gb: number | null = 0.4): PortRow => ({
  port, holder: { kind: "session", pid }, tool: "node", name: null, memoryBytes: gb === null ? null : gb * GB, stop: offerId === null ? null : { id: offerId },
});
export const outsidePort = (port: number, name: string): PortRow => ({ port, holder: { kind: "outside" }, tool: "other", name, memoryBytes: null, stop: null });

export const PORTS: PortRow[] = [
  sessionPort(3000, 502, 11),
  outsidePort(5000, "ControlCenter"),
  sessionPort(5173, 504, 12),
  outsidePort(6768, "Sample Editor"),
  outsidePort(11434, "Sample Models"),
];

const OUTSIDE = [["Sample Models", 2, 6.1, 0.02], ["Sample Editor", 14, 3.8, 0.31], ["Sample Browser", 21, 2.9, 0.12], ["Sample Notes", 3, 1.2, 0.01], ["ControlCenter", 1, 0.1, 0.03]] as const;
const SMALLER = Array.from({ length: 14 }, (_, index) => [`Sample Helper ${index + 1}`, 1, 0.09, 0.01] as const);

/** This computer calm: one session at a build, 2.6 of 18 cores. */
export const CALM: LoadRead = {
  status: "read",
  worktrees: {},
  outside: [],
  sessions: {
    501: programs(["node", 10, 0.5, 0.01], ["agent", 1, 0.27, 0.02], ["git", 4, 0.03, 0]),
    502: programs(["rust", 1, 0.9, 0.6], ["node", 26, 0.8, 0.2], ["agent", 2, 0.45, 0.1], ["other", 28, 0.05, 0]),
    503: programs(["node", 11, 0.5, 0.01], ["agent", 1, 0.26, 0.01], ["git", 5, 0.04, 0]),
    504: programs(["node", 11, 0.6, 0.03], ["agent", 1, 0.26, 0.01], ["other", 14, 0.04, 0]),
    505: programs(["node", 9, 0.4, 0.01], ["agent", 1, 0.3, 0.01]),
  },
  mac: { memoryUsedBytes: 31 * GB, memoryTotalBytes: 64 * GB, pressure: "normal", cpuCores: 2.6, coreCount: 18, gpuPercent: 9, loadAverage1: 3.2, loadAverage5: 3.4 },
  ports: PORTS,
  outsidePrograms: { programs: [...OUTSIDE, ...SMALLER].map(([name, count, gb, cpuCores]) => ({ name, count, memoryBytes: gb * GB, cpuCores })), rest: null },
};

/** Two sessions at 6.8 and 7.2 cores: loaded, not overloaded. */
export const LOADED: LoadRead = {
  ...CALM,
  sessions: {
    ...CALM.sessions,
    501: programs(["node", 15, 1.9, 6.7], ["agent", 1, 0.35, 0.1], ["git", 66, 0.05, 0]),
    502: programs(["node", 18, 2.1, 4.1], ["rust", 9, 1.2, 3], ["agent", 2, 0.45, 0.1], ["other", 25, 0.05, 0]),
  },
  mac: { ...CALM.mac!, memoryUsedBytes: 34 * GB, cpuCores: 14.4, loadAverage1: 14, loadAverage5: 11 },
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

export async function openResources(page: Page, load: LoadRead, options: OpenOptions & { samples?: readonly SampleSession[] } = {}) {
  const { samples = FIVE, ...rest } = options;
  const world = monitorWorld(Date.now(), samples);
  await openWorkStatus(page, world.rows, world.activity, { width: 1440, height: 900, sessions: world.sessions, load, ...rest });
  await page.getByTestId("monitor-tab-resources").click();
  await page.getByTestId("monitor-port").first().waitFor();
}
