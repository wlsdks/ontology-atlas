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

/**
 * Harness › Experiments' answers over a repository held as text: the list (`read_harness_experiments`)
 * or, with `file`, that record's text (`read_harness_experiment_text`), as the app's commands give them.
 * @param {{ files: Record<string, string>, file?: string | null }} repository
 * @returns {Promise<{ ok: unknown } | { error: string }>}
 */
export function askHarnessExperiments({ files, file = null }) {
  return file === null
    ? askServeProgram({ command: "read_harness_experiments", files })
    : askServeProgram({ command: "read_harness_experiment_text", files, file });
}
