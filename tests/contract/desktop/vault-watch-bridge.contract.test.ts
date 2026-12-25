import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SIDECAR_PATHS } from "@/entities/vault-session/model/local-vault/sidecar-paths";

/**
 * What the folder watch must report beside the notes. That the page hears it is
 * `page-names-what-the-app-registers.contract.test.ts`.
 */

function read(relative: string): string {
  return readFileSync(join(process.cwd(), relative), "utf8");
}

describe("folder watch bridge", () => {
  it("the watcher reports every hidden file the page reads, and Rust reads the record the page names", () => {
    const listed = read("src-tauri/crates/granted-vault/src/walk.rs").match(/VAULT_AGENT_CONFIG_FILES: &\[&str\] = &\[([^\]]*)\]/);
    const reported = [...(listed?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const outsideSidecarFolder = Object.values(SIDECAR_PATHS).flat().filter((path) => !path.startsWith(".ontology-atlas/"));
    expect(outsideSidecarFolder.toSorted()).toEqual(reported.toSorted());
    const record = read("src-tauri/crates/map-analysis-record/src/lib.rs").match(/RECORD_FILE: &str = "([^"]+)"/);
    expect(SIDECAR_PATHS.mapAnalysisRecord).toEqual([`.ontology-atlas/${record?.[1]}`]);
  });
});
