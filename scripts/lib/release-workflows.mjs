/**
 * The workflow files that make one release: `release-macos.yml` admits, signs and publishes, and the two
 * others build every unsigned file it takes. Their job names never repeat, so a check that asks about a
 * job by its name reads them as one text.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

export const RELEASE_WORKFLOW_PATH = '.github/workflows/release-macos.yml';
export const RELEASE_FILES_WORKFLOW_PATH = '.github/workflows/build-release-files.yml';
export const MACOS_RELEASE_FILES_WORKFLOW_PATH = '.github/workflows/build-release-files-macos.yml';

export function readReleaseWorkflows(root = process.cwd()) {
  return [RELEASE_WORKFLOW_PATH, RELEASE_FILES_WORKFLOW_PATH, MACOS_RELEASE_FILES_WORKFLOW_PATH].map((file) => readFileSync(path.join(root, file), 'utf8')).join('\n');
}
