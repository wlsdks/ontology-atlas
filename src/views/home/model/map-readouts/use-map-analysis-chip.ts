import { useEffect, useMemo, useState } from "react";

import type { LocalVaultState } from "@/entities/vault-session";
import { isMappingActive, useFolderMappingRun } from "@/features/work-run";
import { widestProjectLine } from "@/shared/lib/vault-document/mapping-share";
import { mapAnalysisChipModel, type MapAnalysisChipModel } from "../../lib/map-analysis/map-analysis-chip";

type LocalVault = Pick<LocalVaultState, "status" | "manifest" | "mapAnalysisRecord" | "agentActivityStatus">;

const CONCEPT_KINDS: ReadonlySet<string> = new Set(["project", "domain", "capability", "element"]);

function isConceptKind(kind: unknown): boolean {
  return typeof kind === "string" && CONCEPT_KINDS.has(kind);
}

/** The app writes the heartbeat when a turn starts and clears it when the turn ends. */
function isTurnRunning(status: LocalVaultState["agentActivityStatus"]): boolean {
  return status.heartbeat !== null && status.valid && !status.stale && status.heartbeat.state !== "complete";
}

function turnCompletedAt(status: LocalVaultState["agentActivityStatus"]): number | null {
  if (!status.valid || status.heartbeat?.state !== "complete") return null;
  const atMs = Date.parse(status.heartbeat.updatedAt);
  return Number.isFinite(atMs) ? atMs : null;
}

function nextLocalMidnightMs(nowMs: number): number {
  const next = new Date(nowMs);
  next.setHours(24, 0, 0, 0);
  return next.getTime();
}

/**
 * The map analysis chip for the open folder: the project notes' widest line, the record the MCP
 * server keeps, and whether a press is mapping now or an agent turn is running in the folder. Null on the sample or before the folder is read.
 * The clock moves when the running window ends and at local midnight, so "today" turns into
 * "yesterday" without a reload.
 */
export function useMapAnalysisChip(vault: LocalVault, folderPath: string | null): MapAnalysisChipModel | null {
  const mappingRun = useFolderMappingRun(folderPath ?? "");
  const pressRunning = mappingRun !== null && isMappingActive(mappingRun);
  const turnRunning = isTurnRunning(vault.agentActivityStatus);
  const turnCompletedAtMs = turnCompletedAt(vault.agentActivityStatus);
  const loaded = vault.status === "loaded" ? vault.manifest : null;
  const projects = useMemo(() => (loaded?.docs ?? []).filter((doc) => doc.frontmatter.kind === "project"), [loaded]);
  const mapEmpty = useMemo(() => !(loaded?.docs ?? []).some((doc) => isConceptKind(doc.frontmatter.kind)), [loaded]);
  const record = vault.mapAnalysisRecord;
  const [clockMs, setNowMs] = useState(() => Date.now());
  // The record arrives with the clock it was read at, so it renders against that time in its first frame.
  const nowMs = record.kind === "read" ? Math.max(clockMs, record.readAtMs) : clockMs;
  const model = useMemo(() => {
    if (!loaded) return null;
    const widest = widestProjectLine(projects.map((doc) => ({ project: doc.slug, figures: doc.notMappedAreas ?? null })));
    return mapAnalysisChipModel({ hasProject: projects.length > 0, noteFigures: widest?.figures ?? null, record, pressRunning, turnRunning, turnCompletedAtMs, mapEmpty, nowMs });
  }, [loaded, projects, record, pressRunning, turnRunning, turnCompletedAtMs, mapEmpty, nowMs]);
  const wakeAtMs = model ? Math.min(model.runningUntilMs ?? Number.POSITIVE_INFINITY, nextLocalMidnightMs(nowMs)) : null;
  useEffect(() => {
    if (wakeAtMs === null) return undefined;
    const timer = window.setTimeout(() => setNowMs(Date.now()), Math.max(0, wakeAtMs - Date.now()));
    return () => window.clearTimeout(timer);
  }, [wakeAtMs]);
  return model;
}
