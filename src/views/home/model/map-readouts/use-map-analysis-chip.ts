import { useEffect, useMemo, useState } from "react";

import { isAgentTurnRunning, type LocalVaultState } from "@/entities/vault-session";
import { isMappingActive, useFolderMappingRun, useWidestProjectLine } from "@/features/work-run";
import { mapAnalysisChipModel, type MapAnalysisChipModel } from "../../lib/map-analysis/map-analysis-chip";
import { afterDelay } from "@/shared/lib/scheduling/sleep";

type LocalVault = Pick<LocalVaultState, "status" | "manifest" | "mapAnalysisRecord" | "agentActivityStatus">;

const CONCEPT_KINDS: ReadonlySet<string> = new Set(["project", "domain", "capability", "element"]);

function isConceptKind(kind: unknown): boolean {
  return typeof kind === "string" && CONCEPT_KINDS.has(kind);
}

function turnCompletedAt(status: LocalVaultState["agentActivityStatus"]): number | null {
  if (!status.valid || status.heartbeat?.state !== "complete") return null;
  const atMs = Date.parse(status.heartbeat.updatedAt);
  return Number.isFinite(atMs) ? atMs : null;
}

function latestLineAtMs(record: LocalVaultState["mapAnalysisRecord"]): number | null {
  const latest = record.kind === "read" ? record.analyses.at(-1) : undefined;
  const atMs = latest ? Date.parse(latest.at) : Number.NaN;
  return Number.isFinite(atMs) ? atMs : null;
}

function nextLocalMidnightMs(nowMs: number): number {
  const next = new Date(nowMs);
  next.setHours(24, 0, 0, 0);
  return next.getTime();
}

/**
 * The map analysis chip for the open folder: the project notes' widest line, the record the MCP
 * server keeps, and whether a press is mapping now or an agent turn is running in the folder. Null on
 * the sample or before the folder is read, `undefined` while a folder's first share is asked for.
 * The clock moves when the running window ends and at local midnight, so "today" turns into
 * "yesterday" without a reload.
 */
export function useMapAnalysisChip(vault: LocalVault, folderPath: string | null): MapAnalysisChipModel | null | undefined {
  const mappingRun = useFolderMappingRun(folderPath ?? "");
  const pressRunning = mappingRun !== null && isMappingActive(mappingRun);
  const turnRunning = isAgentTurnRunning(vault.agentActivityStatus);
  // The app clears its heartbeat when a turn ends: the record's last line when it goes is that turn's.
  const lastLineAtMs = latestLineAtMs(vault.mapAnalysisRecord);
  const [turnEnd, setTurnEnd] = useState({ folderPath, running: turnRunning, finishedLineAtMs: null as number | null });
  if (turnEnd.folderPath !== folderPath) setTurnEnd({ folderPath, running: turnRunning, finishedLineAtMs: null });
  else if (turnEnd.running !== turnRunning) {
    setTurnEnd({ folderPath, running: turnRunning, finishedLineAtMs: turnRunning ? turnEnd.finishedLineAtMs : lastLineAtMs });
  }
  const turnCompletedAtMs = turnCompletedAt(vault.agentActivityStatus) ?? turnEnd.finishedLineAtMs;
  const loaded = vault.status === "loaded" ? vault.manifest : null;
  const projects = useMemo(() => (loaded?.docs ?? []).filter((doc) => doc.frontmatter.kind === "project"), [loaded]);
  const mapEmpty = useMemo(() => !(loaded?.docs ?? []).some((doc) => isConceptKind(doc.frontmatter.kind)), [loaded]);
  const lines = useMemo(() => projects.map((doc) => ({ project: doc.slug, counts: doc.notMappedAreas ?? null })), [projects]);
  const widest = useWidestProjectLine(folderPath, lines);
  const record = vault.mapAnalysisRecord;
  const [clockMs, setNowMs] = useState(() => Date.now());
  // The record arrives with the clock it was read at, so it renders against that time in its first frame.
  const nowMs = record.kind === "read" ? Math.max(clockMs, record.readAtMs) : clockMs;
  const model = useMemo(() => {
    if (!loaded) return null;
    if (widest === undefined) return undefined;
    return mapAnalysisChipModel({ hasProject: projects.length > 0, noteShare: widest?.figures.share ?? null, record, pressRunning, turnRunning, turnCompletedAtMs, mapEmpty, nowMs });
  }, [loaded, projects, widest, record, pressRunning, turnRunning, turnCompletedAtMs, mapEmpty, nowMs]);
  const wakeAtMs = model ? Math.min(model.runningUntilMs ?? Number.POSITIVE_INFINITY, nextLocalMidnightMs(nowMs)) : null;
  useEffect(() => {
    if (wakeAtMs === null) return undefined;
    const timer = afterDelay(() => setNowMs(Date.now()), Math.max(0, wakeAtMs - Date.now()));
    return () => timer();
  }, [wakeAtMs]);
  return model;
}
