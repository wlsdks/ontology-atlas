// Answers the app's scan of a connected repository (`scan_agent_files`) in a faked app runtime and
// in unit tests from the code the app runs: the `site-data serve` process the source reads ask too
// (`source-text-program.mjs`). Nothing of the scan is decided here.
import { askServeProgram } from "./source-text-program.mjs";

/**
 * The repository as text by path; `refused` names the paths the app's read refuses, with its code.
 * @typedef {{ files: Record<string, string>, refused?: Record<string, string>, excludedFolder?: string | null }} ScannedRepository
 * `ok` holds the scan and each progress step the app sends before it; `error` the text it fails with.
 * @typedef {{ ok: { scan: unknown, progress: unknown[] } } | { error: string }} ScanAnswer
 */

/**
 * @param {ScannedRepository} repository
 * @returns {Promise<ScanAnswer>}
 */
export function askAgentFileScan({ files, refused = {}, excludedFolder = null }) {
  return askServeProgram({ command: "scan_agent_files", files, refused, excludedFolder });
}
