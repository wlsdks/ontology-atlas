import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { evaluateDesktopDoctor } from "./desktop-doctor.mjs";

function makeDoctorRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "omo-desktop-doctor-"));
  fs.mkdirSync(path.join(root, "docs", "ontology"), { recursive: true });
  fs.writeFileSync(path.join(root, "docs", "ontology", "README.md"), "# Vault\n");
  fs.writeFileSync(path.join(root, "docs", "DESKTOP-MACOS.md"), "# Desktop\n");
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({
      scripts: {
        "dogfood:walk": "node scripts/dogfood/dogfood-mcp-walk.mjs",
      },
    }),
  );
  return root;
}

test("desktop doctor reports ready when required desktop tools are present", () => {
  const root = makeDoctorRoot();
  fs.mkdirSync(
    path.join(
      root,
      "src-tauri",
      "target",
      "release",
      "bundle",
      "macos",
      "Ontology Atlas.app",
    ),
    { recursive: true },
  );
  const report = evaluateDesktopDoctor({
    osPlatform: "darwin",
    root,
    run: ([command]) => {
      if (command === "codesign") {
        return {
          status: 0,
          stdout: "",
          stderr: "Authority=Developer ID Application: Example Corp\nTeamIdentifier=ABCDE12345\n",
        };
      }
      return {
        status: 0,
        stdout:
          command === "pnpm"
            ? "tauri-cli 2.11.2"
            : command === "cargo"
              ? "cargo 1.90.0"
              : command === "rustc"
                ? "rustc 1.90.0"
                : command === "python3"
                  ? "Python 3.13.1"
                  : "/Applications/Xcode.app/Contents/Developer",
        stderr: "",
      };
    },
  });

  assert.equal(report.status, "ready");
  assert.equal(report.checks.filter((check) => check.status === "ok").length, 9);
  assert.equal(
    report.checks.find((check) => check.id === "local-app-signing")?.status,
    "ok",
  );
  assert.match(
    report.checks.find((check) => check.id === "local-app-signing")?.output ?? "",
    /Developer ID Application/,
  );
  assert.equal(
    report.checks.find((check) => check.id === "dogfood-vault")?.status,
    "ok",
  );
  assert.equal(
    report.checks.find((check) => check.id === "mcp-walk")?.output,
    "pnpm dogfood:walk",
  );
  assert.match(report.nextAction, /pnpm desktop:build/);
  assert.match(report.nextAction, /pnpm dogfood:walk/);
});

test("desktop doctor warns when the local app bundle is ad-hoc signed", () => {
  const root = makeDoctorRoot();
  fs.mkdirSync(
    path.join(
      root,
      "src-tauri",
      "target",
      "release",
      "bundle",
      "macos",
      "Ontology Atlas.app",
    ),
    { recursive: true },
  );
  const report = evaluateDesktopDoctor({
    osPlatform: "darwin",
    root,
    run: ([command]) => {
      if (command === "codesign") {
        return {
          status: 0,
          stdout: "",
          stderr: "Signature=adhoc\nTeamIdentifier=not set\n",
        };
      }
      return { status: 0, stdout: `${command} ok`, stderr: "" };
    },
  });

  assert.equal(report.status, "ready");
  assert.equal(
    report.checks.find((check) => check.id === "local-app-signing")?.status,
    "warning",
  );
  assert.match(
    report.checks.find((check) => check.id === "local-app-signing")?.output ?? "",
    /ad-hoc local build/,
  );
  assert.match(
    report.checks.find((check) => check.id === "local-app-signing")?.installHint ?? "",
    /pnpm desktop:sign/,
  );
});

test("desktop doctor reports missing Cargo as a build blocker", () => {
  const report = evaluateDesktopDoctor({
    osPlatform: "darwin",
    root: makeDoctorRoot(),
    run: ([command]) => ({
      status: command === "cargo" ? 127 : 0,
      stdout: command === "cargo" ? "" : `${command} ok`,
      stderr: command === "cargo" ? "command not found: cargo" : "",
    }),
  });

  assert.equal(report.status, "blocked");
  assert.equal(report.checks.find((check) => check.id === "cargo")?.status, "missing");
  assert.match(report.nextAction, /Install Rust with rustup/);
});

test("desktop doctor skips Xcode command line tools outside macOS", () => {
  const report = evaluateDesktopDoctor({
    osPlatform: "linux",
    root: makeDoctorRoot(),
    run: () => ({ status: 0, stdout: "ok", stderr: "" }),
  });

  assert.equal(report.status, "ready");
  assert.equal(
    report.checks.find((check) => check.id === "xcode-select")?.status,
    "skipped",
  );
});

test("desktop doctor blocks when local ontology handoff files are missing", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "omo-desktop-doctor-empty-"));
  fs.writeFileSync(path.join(root, "package.json"), JSON.stringify({ scripts: {} }));

  const report = evaluateDesktopDoctor({
    osPlatform: "darwin",
    root,
    run: () => ({ status: 0, stdout: "ok", stderr: "" }),
  });

  assert.equal(report.status, "blocked");
  assert.equal(
    report.checks.find((check) => check.id === "dogfood-vault")?.status,
    "missing",
  );
  assert.equal(
    report.checks.find((check) => check.id === "mcp-walk")?.status,
    "missing",
  );
  assert.match(report.nextAction, /docs\/ontology/);
});

test("desktop doctor warns, without blocking, when python3 is too old for the DMG layout", () => {
  for (const python of [
    { status: 0, stdout: "Python 3.9.6\n", stderr: "" },
    { status: 127, stdout: "", stderr: "command not found: python3" },
  ]) {
    const report = evaluateDesktopDoctor({
      osPlatform: "darwin",
      root: makeDoctorRoot(),
      run: ([command]) => (command === "python3" ? python : { status: 0, stdout: `${command} ok`, stderr: "" }),
    });
    const check = report.checks.find((entry) => entry.id === "dmg-layout-python");
    assert.equal(check?.status, "warning");
    assert.equal(check?.required, false);
    assert.equal(report.status, "ready", "the app build's --require-runtime run has no Python of its own");
    assert.match(check?.installHint ?? "", /3\.11/);
  }
});

test("desktop doctor finds a versioned Python when python3 is the Mac's older one", () => {
  const versions = { python3: "Python 3.9.6\n", "python3.15": "Python 3.15.3\n" };
  const report = evaluateDesktopDoctor({
    osPlatform: "darwin",
    root: makeDoctorRoot(),
    run: ([command]) =>
      command in versions
        ? { status: 0, stdout: versions[command], stderr: "" }
        : { status: 0, stdout: `${command} ok`, stderr: "" },
  });
  const check = report.checks.find((entry) => entry.id === "dmg-layout-python");
  assert.equal(check?.status, "ok");
  assert.match(check?.output ?? "", /^python3\.15: Python 3\.15/);
});

test("desktop doctor skips the DMG layout Python check off macOS", () => {
  const report = evaluateDesktopDoctor({
    osPlatform: "linux",
    root: makeDoctorRoot(),
    run: ([command]) => ({ status: 0, stdout: `${command} ok`, stderr: "" }),
  });
  assert.equal(report.checks.find((check) => check.id === "dmg-layout-python")?.status, "skipped");
});
