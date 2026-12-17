#!/usr/bin/env node
// Vault validator CLI — makes silent frontmatter corruption visible.
//
// Usage:
//   node scripts/vault/validate-vault.mjs [vaultDir]
//   node scripts/vault/validate-vault.mjs --help
//   pnpm vault:validate
//
// Default vaultDir = docs/ontology (this project's dogfood vault).
// Exits 1 if there is any error; exits 0 when only warnings were found; exits 2 when the folder or
// the program that validates it is missing.

import { spawnSync } from "node:child_process";
import { stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { siteDataProgramPath, siteDataRefusal } from "../packaging/build-site-data.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "../..");

export function validateVaultUsage() {
  return [
    "Usage: node scripts/vault/validate-vault.mjs [vaultDir]",
    "",
    "Validates markdown frontmatter integrity for an ontology vault.",
    "",
    "Arguments:",
    "  vaultDir     Vault folder to scan. Defaults to docs/ontology.",
    "",
    "Options:",
    "  -h, --help   Show this help text.",
  ].join("\n");
}

export function parseValidateVaultArgs({
  argv = process.argv,
  cwd = process.cwd(),
} = {}) {
  const args = argv.slice(2);
  if (args[0] === "--") {
    args.shift();
  }
  if (args.includes("--help") || args.includes("-h")) {
    return { help: true };
  }
  if (args.length > 1) {
    return {
      error: `Unexpected argument: ${args[1]}`,
      exitCode: 2,
    };
  }
  if (args[0]?.startsWith("-")) {
    return {
      error: `Unknown option: ${args[0]}`,
      exitCode: 2,
    };
  }
  return {
    vaultDir: args[0]
      ? path.resolve(cwd, args[0])
      : path.join(ROOT, "docs", "ontology"),
  };
}

async function validateVaultDir(vaultDir) {
  try {
    const stats = await stat(vaultDir);
    if (!stats.isDirectory()) {
      return `Vault path is not a directory: ${vaultDir}`;
    }
    return null;
  } catch (error) {
    if (error?.code === "ENOENT") {
      return `Vault path does not exist: ${vaultDir}`;
    }
    throw error;
  }
}

/**
 * The findings of `vaultDir` from the `site-data` program, which reports them by the code the MCP
 * server's `validate_vault` uses, so this lane and an agent read one answer for one folder.
 */
function rustValidation(vaultDir) {
  const refusal = siteDataRefusal(ROOT);
  if (refusal) return { failure: `The vault is validated by the app's Rust code, and ${refusal}` };
  const run = spawnSync(siteDataProgramPath(ROOT), ["validate", "--vault", vaultDir], {
    encoding: "utf8",
    maxBuffer: 256 * 1024 * 1024,
  });
  if (run.status !== 0) {
    return { failure: `site-data validate ended with ${run.signal ?? `exit ${run.status}`}: ${run.stderr.trim()}` };
  }
  return { validation: JSON.parse(run.stdout) };
}

/**
 * The meaning codes this lane counts, in the order the summary prints them.
 *
 * Named rather than derived so a code that stops firing is visible as a zero
 * instead of silently disappearing from the line. A summary that only lists what
 * it found cannot tell "none of these" from "this check is gone".
 */
const MEANING_CODES = [
  "definition-missing",
  "boundary-missing",
  "uncertainty-missing",
  "epistemic-exclusion",
  "slug-outside-kind-folder",
];

export async function main({ argv = process.argv, cwd = process.cwd() } = {}) {
  const parsed = parseValidateVaultArgs({ argv, cwd });
  if (parsed.help) {
    console.log(validateVaultUsage());
    return 0;
  }
  if (parsed.error) {
    console.error(parsed.error);
    console.error(validateVaultUsage());
    return parsed.exitCode;
  }
  const vaultDir = parsed.vaultDir;
  const vaultDirFailure = await validateVaultDir(vaultDir);
  if (vaultDirFailure) {
    console.error(vaultDirFailure);
    return 2;
  }

  const { validation, failure } = rustValidation(vaultDir);
  if (failure) {
    console.error(failure);
    return 2;
  }
  const { scanned, problems, summary } = validation;
  if (summary.vaultWalk) console.log(`[validate-vault] ${summary.vaultWalk.hint}`);

  if (problems.length === 0) {
    console.log(`[validate-vault] ${scanned} files scanned — 0 issues. vault clean ✓`);
    return 0;
  }

  for (const { slug, issues } of problems) {
    console.log(`\n${path.relative(ROOT, path.join(vaultDir, `${slug}.md`))}`);
    for (const issue of issues) {
      const tag = issue.severity === "error" ? "✗ ERROR" : "▲ WARN ";
      console.log(`  ${tag}  [${issue.code}] ${issue.message ?? ""}`.trimEnd());
    }
  }

  const meaningCounts = countMeaningIssues(problems);
  const meaningLine = MEANING_CODES.map((code) => `${code} ${meaningCounts[code]}`).join(" · ");
  console.log(
    `\n[validate-vault] ${scanned} files / ${problems.length} issues (error ${summary.errorFiles} · warning ${summary.warningFiles})`,
  );
  // The meaning half on its own line: it is a different question from
  // frontmatter integrity, it never changes the exit code, and rolling it into
  // the warning total would hide how much of the total it is.
  console.log(`[validate-vault] meaning (advisory, exit unaffected): ${meaningLine}`);

  return summary.errorFiles > 0 ? 1 : 0;
}

/** Per-code counts, one per issue, so a document missing both boundary sides counts twice. */
function countMeaningIssues(problems) {
  const counts = Object.fromEntries(MEANING_CODES.map((code) => [code, 0]));
  for (const { issues } of problems) {
    for (const issue of issues) {
      if (issue.code in counts) counts[issue.code] += 1;
    }
  }
  return counts;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  // `exitCode`, not `exit()`: on macOS a pipe is written asynchronously, and exiting at once cuts
  // a long report short.
  main().then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    console.error(error);
    process.exitCode = 2;
  });
}
