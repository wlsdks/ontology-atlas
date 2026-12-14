// What every part of the gateway capture agrees on: where the real repository is,
// the fake roots the app is told about, and one timestamp for every file it reads.
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
/** Where each shown repository keeps its vault. */
export const VAULT_PATH = "docs/ontology";
export const FAKE_SOURCE_ROOT = "/work/ontology-atlas";
export const FAKE_VAULT_ROOT = `${FAKE_SOURCE_ROOT}/${VAULT_PATH}`;
/** The FDE picture's organization folder, held only in memory. */
export const FAKE_ORGANIZATION_ROOT = "/work/customer-organization";
/** The Overview's example store, a real repository in a temporary folder. */
export const FAKE_STORE_ROOT = "/work/online-store";
export const VAULT_DIR = path.join(REPO, VAULT_PATH);
export const MTIME = Date.parse("2026-09-23T09:00:00Z");

/**
 * A repository the app is shown: `dir` is where it really is, `sourceRoot` and `vaultRoot` the paths
 * the app is told.
 */
export const shownRepository = (dir, sourceRoot) => ({ dir, sourceRoot, vaultRoot: `${sourceRoot}/${VAULT_PATH}` });
export const ATLAS_REPOSITORY = shownRepository(REPO, FAKE_SOURCE_ROOT);

export const sha256 = (text) => createHash("sha256").update(text).digest("hex");
