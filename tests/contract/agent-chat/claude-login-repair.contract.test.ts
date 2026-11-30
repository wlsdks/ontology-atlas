import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  APP_BUNDLE_IDENTIFIER,
  CLAUDE_ISOLATED_CONFIG_SUBPATH,
  claudeLoginRepairCommand,
} from "@/features/acp-session/model/trouble/claude-login-repair";

/**
 * The repair line must name the folder the app actually uses, since Claude keeps the login in a
 * keychain entry per config directory. The `tauri.conf.json` identifier and this command are
 * pinned together.
 */
const TAURI_CONF = JSON.parse(
  readFileSync(join(process.cwd(), "src-tauri", "tauri.conf.json"), "utf8"),
) as { identifier?: string };

describe("app-owned login repair command", () => {
  it("the bundle identifier equals the real app settings", () => {
    expect(TAURI_CONF.identifier).toBe(APP_BUNDLE_IDENTIFIER);
  });

  it("quotes a path with spaces — otherwise pasting it does not work either", () => {
    const cmd = claudeLoginRepairCommand();
    expect(cmd).toMatch(/"\$HOME\/[^"]*Application Support[^"]+"/);
  });

  /**
   * The command must delete the shadow keychain entry, not log in again: a login under the app
   * folder creates an entry that shadows the user credential and dies when the token rotates.
   */
  it("deletes the shadow entry rather than logging in", () => {
    const cmd = claudeLoginRepairCommand();
    expect(cmd).toContain("delete-generic-password");
    expect(cmd).toContain("Claude Code-credentials-");
    expect(cmd, "making the user log in again lays the same trap again").not.toContain("claude /login");
    expect(cmd).not.toContain("claude auth login");
  });

  /**
   * A pinned hash is correct only on that one machine — home paths differ per
   * person. Let the shell compute it, and check that the computation targets the
   * same place as Rust.
   */
  it("the shell computes the entry name — from that machine's home path", () => {
    const cmd = claudeLoginRepairCommand();
    expect(cmd).toMatch(/shasum -a 256/);
    expect(cmd).toMatch(/cut -c1-8/);
    expect(cmd).not.toMatch(/Claude Code-credentials-[0-9a-f]{8}/);
  });

  it("does not touch the user's folder", () => {
    expect(claudeLoginRepairCommand()).not.toMatch(/\$HOME\/\.claude(\/|"|\s|$)/);
  });

  /*
   * ⚠️ Without this check, the checks above would pass on an empty string.
   */
  it("the command is not empty", () => {
    expect(claudeLoginRepairCommand().length).toBeGreaterThan(40);
  });
});
