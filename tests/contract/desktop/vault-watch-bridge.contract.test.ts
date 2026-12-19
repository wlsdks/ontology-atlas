import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SIDECAR_PATHS } from "@/entities/vault-session/model/local-vault/sidecar-paths";

/**
 * Keeps the folder-watch bridge alive: the app uses an OS watcher with a 500ms debounce, and the
 * front end listens for the event it emits.
 */

function read(relative: string): string {
  return readFileSync(join(process.cwd(), relative), "utf8");
}

describe("folder watch bridge", () => {
  it("the watcher reports every hidden file the page reads, and Rust reads the record the page names", () => {
    const listed = read("src-tauri/src/vault/walk.rs").match(/VAULT_AGENT_CONFIG_FILES: &\[&str\] = &\[([^\]]*)\]/);
    const reported = [...(listed?.[1] ?? "").matchAll(/"([^"]+)"/g)].map((match) => match[1]);
    const outsideSidecarFolder = Object.values(SIDECAR_PATHS).flat().filter((path) => !path.startsWith(".ontology-atlas/"));
    expect(outsideSidecarFolder.toSorted()).toEqual(reported.toSorted());
    const record = read("src-tauri/crates/map-analysis-record/src/lib.rs").match(/RECORD_FILE: &str = "([^"]+)"/);
    expect(SIDECAR_PATHS.mapAnalysisRecord).toEqual([`.ontology-atlas/${record?.[1]}`]);
  });

  it("app side: the Rust watcher emits vault-changed", () => {
    const rust = read("src-tauri/src/vault/watch.rs");
    expect(rust, "the start_vault_watch command disappeared").toContain("start_vault_watch");
    expect(rust, "the vault-changed event name changed — it breaks the pairing with the frontend listener").toContain(
      "vault-changed",
    );
  });

  it("front-end side: there is a bridge that really listens for that event", () => {
    const bridge = read("src/entities/vault-session/model/vault-provider/TauriVaultWatchBridge.tsx");
    expect(bridge).toContain("start_vault_watch");
    expect(
      bridge,
      "Without a listener the screen does nothing when Rust emits the event, " +
        "which is the quietest kind of failure.",
    ).toContain("vault-changed");
  });
});
