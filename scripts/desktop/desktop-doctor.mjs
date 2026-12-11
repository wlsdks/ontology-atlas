#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { platform } from "node:os";
import { pathToFileURL } from "node:url";
import { parsePythonVersion, pythonCanWriteLayout } from "../lib/macos-artifact/macos-dmg-layout.mjs";

export function evaluateDesktopDoctor({
  run = runCommand,
  osPlatform = platform(),
  root = process.cwd(),
} = {}) {
  const checks = [
    {
      id: "tauri-cli",
      label: "Tauri CLI",
      command: ["pnpm", "--silent", "tauri", "--version"],
      required: true,
      installHint: "Run pnpm install so @tauri-apps/cli is available.",
    },
    {
      id: "cargo",
      label: "Cargo",
      command: ["cargo", "--version"],
      required: true,
      installHint: "Install Rust with rustup before running pnpm desktop:build.",
    },
    {
      id: "rustc",
      label: "Rust compiler",
      command: ["rustc", "--version"],
      required: true,
      installHint: "Install Rust with rustup before running pnpm desktop:build.",
    },
    {
      id: "xcode-select",
      label: "Xcode command line tools",
      command: ["xcode-select", "-p"],
      required: osPlatform === "darwin",
      skipped: osPlatform !== "darwin",
      installHint: "Run xcode-select --install on macOS before signing or bundling.",
    },
  ].map((check) => evaluateCheck(check, run));

  checks.push(evaluateDmgLayoutPythonCheck({ osPlatform, run }));
  checks.push(...evaluateLocalOntologyChecks(root));
  checks.push(evaluateLocalAppSigningCheck({ root, osPlatform, run }));

  const requiredFailures = checks.filter(
    (check) => check.required && check.status === "missing",
  );

  return {
    status: requiredFailures.length === 0 ? "ready" : "blocked",
    platform: osPlatform,
    checks,
    nextAction:
      requiredFailures[0]?.installHint ??
      "Run pnpm desktop:build, smoke /docs, /ontology, /topology, and /ontology/edit, then run pnpm dogfood:walk.",
  };
}

/**
 * Packaging the DMG writes the install window's layout with Python 3.11 or later and fetches two
 * hash-pinned wheels with pip. Only the DMG step needs it, and the app build runs this doctor with
 * `--require-runtime` on a runner that sets up no Python, so a missing or old one is a warning.
 */
function evaluateDmgLayoutPythonCheck({ osPlatform, run }) {
  const base = {
    id: "dmg-layout-python",
    label: "Python 3.11+ for the DMG layout",
    required: false,
    command: "python3 --version",
    installHint:
      "Put Python 3.11 or later on PATH as python3 before pnpm desktop:build; its first run fetches two pinned wheels with pip, so it needs the network once.",
  };
  if (osPlatform !== "darwin") {
    return { ...base, status: "skipped", output: "the DMG is packaged on macOS only" };
  }
  const result = run(["python3", "--version"]);
  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  const version = result.status === 0 ? parsePythonVersion(output) : null;
  if (pythonCanWriteLayout(version)) {
    return { ...base, status: "ok", output: firstLine(output) };
  }
  return {
    ...base,
    status: "warning",
    output: version ? `${firstLine(output)} is older than 3.11` : `no python3 (${firstLine(output || `exit ${String(result.status ?? "unknown")}`)})`,
  };
}

function evaluateLocalOntologyChecks(root) {
  const packageJsonPath = path.join(root, "package.json");
  const pkg = fs.existsSync(packageJsonPath)
    ? JSON.parse(fs.readFileSync(packageJsonPath, "utf8"))
    : {};

  return [
    evaluateStaticCheck({
      id: "dogfood-vault",
      label: "Dogfood ontology vault",
      ok: fs.existsSync(path.join(root, "docs", "ontology", "README.md")),
      output: "docs/ontology is available as the local source-of-truth vault",
      installHint: "Run from the ontology-atlas repo root so docs/ontology can be verified.",
    }),
    evaluateStaticCheck({
      id: "mcp-walk",
      label: "MCP dogfood walk",
      ok: Boolean(pkg.scripts?.["dogfood:walk"]),
      output: "pnpm dogfood:walk",
      installHint: "Restore package.json script dogfood:walk before desktop handoff smoke.",
    }),
    evaluateStaticCheck({
      id: "desktop-docs",
      label: "Offline desktop docs",
      ok: fs.existsSync(path.join(root, "docs", "DESKTOP-MACOS.md")),
      output: "docs/DESKTOP-MACOS.md is available for packaged offline reference",
      installHint: "Restore docs/DESKTOP-MACOS.md so desktop setup can be read offline.",
    }),
  ];
}

function evaluateLocalAppSigningCheck({ root, osPlatform, run }) {
  const appPath = path.join(
    root,
    "src-tauri",
    "target",
    "release",
    "bundle",
    "macos",
    "Ontology Atlas.app",
  );
  const base = {
    id: "local-app-signing",
    label: "Local .app signing",
    required: false,
    command: `codesign -dv --verbose=4 "${appPath}"`,
    installHint:
      "For public direct downloads, run pnpm desktop:release-secrets, pnpm desktop:sign, pnpm desktop:notarize, then pnpm desktop:verify-release-dmg.",
  };

  if (osPlatform !== "darwin") {
    return {
      ...base,
      status: "skipped",
      output: "macOS signing inspection requires Darwin",
    };
  }

  if (!fs.existsSync(appPath)) {
    return {
      ...base,
      status: "skipped",
      output: "no local .app bundle yet; run pnpm desktop:build:app",
    };
  }

  const result = run(["codesign", "-dv", "--verbose=4", appPath]);
  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
  if (result.status !== 0) {
    return {
      ...base,
      status: "warning",
      output: `codesign inspection failed: ${firstLine(output || `exit ${String(result.status ?? "unknown")}`)}`,
    };
  }

  if (
    /Authority=Developer ID Application:/i.test(output) &&
    !/Signature=adhoc/i.test(output)
  ) {
    return {
      ...base,
      status: "ok",
      output: firstLine(output),
    };
  }

  return {
    ...base,
    status: "warning",
    output: `ad-hoc local build; not a public direct-download release artifact (${firstLine(output)})`,
  };
}

function evaluateStaticCheck({ id, label, ok, output, installHint }) {
  return {
    id,
    label,
    required: true,
    command: "local file check",
    status: ok ? "ok" : "missing",
    output: ok ? output : "missing",
    installHint,
  };
}

function evaluateCheck(check, run) {
  if (check.skipped) {
    return {
      ...check,
      command: check.command.join(" "),
      status: "skipped",
      output: "not required on this platform",
    };
  }

  const result = run(check.command);
  const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();

  return {
    ...check,
    command: check.command.join(" "),
    status: result.status === 0 ? "ok" : "missing",
    output: output || `exit ${String(result.status ?? "unknown")}`,
  };
}

function runCommand(command) {
  const result = spawnSync(command[0], command.slice(1), {
    cwd: process.cwd(),
    encoding: "utf8",
  });

  return {
    status: result.status,
    stdout: result.stdout,
    stderr: result.stderr || result.error?.message || "",
  };
}

function renderDoctor(report) {
  const lines = [
    "[desktop-doctor] macOS desktop runtime prerequisites",
    `status: ${report.status}`,
  ];

  for (const check of report.checks) {
    const marker =
      check.status === "ok"
        ? "✓"
        : check.status === "skipped"
          ? "·"
          : check.status === "warning"
            ? "!"
            : "✗";
    lines.push(`${marker} ${check.label}: ${firstLine(check.output)}`);
    if (check.status === "missing" || check.status === "warning") {
      lines.push(`  next: ${check.installHint}`);
    }
  }

  lines.push(`next action: ${report.nextAction}`);
  return lines.join("\n");
}

function firstLine(value) {
  return value.split("\n").find(Boolean) ?? value;
}

function main() {
  const json = process.argv.includes("--json");
  const requireRuntime = process.argv.includes("--require-runtime");
  const report = evaluateDesktopDoctor();

  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(renderDoctor(report));
  }

  if (requireRuntime && report.status !== "ready") {
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main();
}
