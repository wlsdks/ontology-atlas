import {
  type FinishedMapCheck,
  type FinishedMapCheckFile,
  type MapCheckEnd,
  type MapCheckLedgerLine,
  type MapCheckRun,
  type MapCheckSchedule,
  mapCheckLedgerLine,
  WRITTEN_BY_NEWER_ATLAS,
} from "@/entities/library-round";
import { finishMapCheck, mapCheckCounts, newMapCheckIdentities } from "@/features/library-rounds";
import type { MapCheckOutcome, MapCheckResult } from "@/shared/lib/automations/tauri-map-check";
import { parseNativeError } from "@/shared/lib/desktop-shell/native-error";
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

const FOLDER_UNREADABLE = "map-check-folder-unreadable";
const GIT_FAILED = "map-check-git-failed";

interface MapCheckPass {
  schedule: MapCheckSchedule;
  passId: string;
  trigger: MapCheckRun["trigger"];
  startedAt: Date;
  /** Runs the rules in Rust, which writes no file. */
  check: (runId: string) => Promise<MapCheckResult>;
  stop: (runId: string) => Promise<void>;
  finished: FinishedMapCheckFile;
  /** Settles when the person stops the run. */
  aborted: Promise<void>;
}

type Ended =
  | { end: "checked"; result: MapCheckResult; check: FinishedMapCheck }
  | { end: Exclude<MapCheckEnd, "checked">; result?: MapCheckResult; detail?: string };

/**
 * One map check, from the rules' answer to its ledger line, which the runner writes. Only a check
 * that compared something replaces the result file; after any other end the earlier file keeps its bytes.
 * Never throws.
 */
export async function runMapCheckPass(pass: MapCheckPass): Promise<MapCheckLedgerLine> {
  const ended = await endOfCheck(pass);
  const check = ended.end === "checked" ? ended.check : null;
  const endedAt = check?.endedAt ?? new Date().toISOString();
  const run: MapCheckRun = {
    id: pass.passId,
    roundId: pass.schedule.id,
    roundName: pass.schedule.name,
    trigger: pass.trigger,
    startedAt: pass.startedAt.toISOString(),
    endedAt,
    end: ended.end,
    counts: check ? mapCheckCounts(check) : null,
    branch: ended.result?.branch ?? null,
    otherBranch: check?.otherBranch ?? null,
    detail: ended.end === "checked" ? null : (ended.detail ?? null),
    wallMs: ended.result?.wallMs ?? Date.parse(endedAt) - pass.startedAt.getTime(),
    cpuMs: ended.result?.cpuMs ?? 0,
  };
  return mapCheckLedgerLine(run, check ? newMapCheckIdentities(check) : []);
}

const END_OF_OUTCOME = { noGit: "noGit", overTime: "overTime", stopped: "stopped" } as const satisfies Record<
  Exclude<MapCheckOutcome, "checked">,
  MapCheckEnd
>;

async function endOfCheck({ check, stop, finished, aborted, passId }: MapCheckPass): Promise<Ended> {
  let stopped = false;
  const stopping = aborted.then(async () => {
    stopped = true;
    await stop(passId).catch((error: unknown) => reportWebviewError('unhandledrejection', error));
    return null;
  });
  let result: MapCheckResult | null;
  try {
    result = await Promise.race([check(passId), stopping]);
  } catch (error) {
    return stopped ? { end: "stopped" } : failureOf(error);
  }
  if (!result || stopped) return { end: "stopped" };
  if (result.outcome !== "checked") return { end: END_OF_OUTCOME[result.outcome], result };
  if (result.concepts > 0 && result.compared === 0 && result.findings.length === 0) return { end: "nothingCompared", result };
  const previous = await finished.read();
  if (stopped) return { end: "stopped", result };
  const next = finishMapCheck({ result, previous, id: passId, endedAt: new Date() });
  try {
    await finished.replace(next);
  } catch (error) {
    const { code } = parseNativeError(error);
    return code === WRITTEN_BY_NEWER_ATLAS ? { end: "failedRecord", result, detail: code } : { end: "failedRecord", result };
  }
  return { end: "checked", result, check: next };
}

/** An error without a code is reported in its own words, as Git's are. */
function failureOf(error: unknown): Ended {
  const text = error instanceof Error ? error.message : String(error);
  if (text.includes(FOLDER_UNREADABLE)) return { end: "failedFolder" };
  const at = text.indexOf(GIT_FAILED);
  return { end: "failedGit", detail: (at < 0 ? text : text.slice(at + GIT_FAILED.length)).replace(/^[\s:]+/, "").trim() };
}
