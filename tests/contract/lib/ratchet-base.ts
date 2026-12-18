import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/**
 * Judge a change against its own merge base, not a literal: a stored baseline is a shared write
 * target. Only growth fails; a lower count always passes. A deliberate raise is a file
 * `tests/contract/ratchet-raises/<gate>/<slug>.json` added by the change. Without a merge base the
 * recorded absolute ceiling plus all raise records apply.
 */

export const RAISES_DIR = "tests/contract/ratchet-raises";

export type Raise = { file: string; gate: string; raise: number; why: string };

function git(args: string[], cwd: string): string {
  return execFileSync("git", args, { cwd, encoding: "utf8", maxBuffer: 1 << 26, stdio: ["ignore", "pipe", "ignore"] }).trim();
}

/**
 * Same resolution as `scripts/records/check-decision-record.mjs`: `DECISION_BASE_REF` when CI
 * supplies one, then the merge base with `origin/main`, then with `main`.
 */
export function resolveRatchetBase(cwd = process.cwd(), env = process.env): string | null {
  const candidates = [env.DECISION_BASE_REF, "origin/main", "main"].filter(Boolean) as string[];
  for (const ref of candidates) {
    try {
      return git(["merge-base", "HEAD", ref], cwd);
    } catch {
      // try the next candidate
    }
  }
  return null;
}

const CACHE_ROOT = join(tmpdir(), "atlas-ratchet-base");
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * Extract `paths` of commit `sha` into a cached directory and return it, so the same
 * filesystem census that measured the working tree can measure the base unchanged.
 * `git archive` reads objects only: no worktree, no index, no checkout. Paths absent
 * at the base are skipped. Contract files run in parallel workers, so the extraction
 * lands in a private directory and is renamed into place once complete.
 */
export function materializeBase(sha: string, paths: readonly string[], cwd = process.cwd()): string {
  const key = createHash("sha1").update([sha, ...paths].join("\0")).digest("hex").slice(0, 20);
  const dir = join(CACHE_ROOT, key);
  if (existsSync(join(dir, ".complete"))) return dir;

  mkdirSync(CACHE_ROOT, { recursive: true });
  pruneCache(dir);
  const present = presentAt(sha, paths, cwd);
  const staging = `${dir}.${randomUUID()}`; // workers are threads of one process, so a pid is not a private name
  mkdirSync(staging, { recursive: true });
  if (present.length > 0) {
    // A file, not `tar`'s stdin: a child of `spawnSync` can wait for the end of its stdin forever
    // (`askLayoutProgramSync` in `scripts/design/look/layout-program.mjs` says why).
    const archive = `${staging}.tar`;
    try {
      execFileSync("git", ["archive", "--format=tar", `--output=${archive}`, sha, "--", ...present], { cwd, stdio: "ignore" });
      execFileSync("tar", ["-x", "-f", archive, "-C", staging], { stdio: ["ignore", "ignore", "pipe"] });
    } finally {
      rmSync(archive, { force: true });
    }
  }
  writeFileSync(join(staging, ".complete"), sha);
  try {
    renameSync(staging, dir);
  } catch {
    // Another worker finished first; its copy is identical.
    rmSync(staging, { recursive: true, force: true });
  }
  return dir;
}

/** One tree listing, not one `git ls-tree` per path: a large change passes thousands of paths. */
function presentAt(sha: string, paths: readonly string[], cwd: string): string[] {
  const entries = new Set<string>();
  for (const file of git(["ls-tree", "-r", "-z", "--name-only", sha], cwd).split("\0")) {
    for (let end = file.indexOf("/"); end !== -1; end = file.indexOf("/", end + 1)) {
      entries.add(file.slice(0, end));
    }
    entries.add(file);
  }
  return paths.filter((path) => entries.has(path.replace(/\/+$/, "")));
}

function pruneCache(keep: string): void {
  for (const name of readdirSync(CACHE_ROOT)) {
    const p = join(CACHE_ROOT, name);
    if (p === keep) continue;
    try {
      if (Date.now() - statSync(p).mtimeMs > CACHE_TTL_MS) rmSync(p, { recursive: true, force: true });
    } catch {
      // raced with another worker's prune
    }
  }
}

/** Every raise record in the working tree, validated. A malformed record throws rather than counting as zero. */
export function readRaises(cwd = process.cwd()): Raise[] {
  const dir = join(cwd, RAISES_DIR);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .flatMap((entry) => {
      if (!entry.isDirectory()) {
        throw new Error(`${RAISES_DIR}/${entry.name}: move it to ${RAISES_DIR}/<gate>/<slug>.json`);
      }
      return readdirSync(join(dir, entry.name))
        .filter((name) => name.endsWith(".json"))
        .map((name) => ({ folder: entry.name, file: `${RAISES_DIR}/${entry.name}/${name}` }));
    })
    .sort((left, right) => left.file.localeCompare(right.file))
    .map(({ folder, file }) => {
      const record = JSON.parse(readFileSync(join(cwd, file), "utf8")) as Partial<Raise>;
      const problems = raiseProblems(folder, record);
      if (problems.length > 0) throw new Error(`${file}: ${problems.join("; ")}`);
      return { file, gate: record.gate!, raise: record.raise!, why: record.why! };
    });
}

export function raiseProblems(folder: string, record: Partial<Raise>): string[] {
  const problems: string[] = [];
  if (typeof record.gate !== "string" || record.gate === "") problems.push("`gate` must name the ratchet");
  else if (folder !== record.gate) problems.push(`the record must sit in the folder "${record.gate}"`);
  if (!Number.isInteger(record.raise) || (record.raise ?? 0) <= 0) problems.push("`raise` must be a positive integer");
  if (typeof record.why !== "string" || record.why.trim().length < 40) {
    problems.push("`why` must say, in a sentence, why this growth is deliberate");
  }
  return problems;
}

function raiseKey(file: string): string {
  return file.slice(RAISES_DIR.length + 1).replace(/\.json$/, "").replace("/", ".");
}

function raiseKeysAt(sha: string, cwd: string): Set<string> {
  try {
    const files = git(["ls-tree", "-r", "--name-only", sha, "--", `${RAISES_DIR}/`], cwd).split("\n").filter(Boolean);
    return new Set(files.map(raiseKey));
  } catch {
    return new Set();
  }
}

export type RatchetJudgement = {
  gate: string;
  current: number;
  ceiling: number;
  base: string | null;
  atBase: number | null;
  /** Raise records this change adds (absent at the base). */
  added: Raise[];
  /** Fallback ceiling plus every raise record in the tree. */
  absolute: number;
  explain: string;
};

export type RatchetSpec = {
  /** Stable id; raise records name it. */
  gate: string;
  /** Measure the metric with the tree rooted at `root` (the working tree, or the extracted base). */
  measure: (root: string) => number;
  /** What `measure` reads, relative to the repository root; only these are extracted at the base. */
  reads: readonly string[];
  /** Absolute ceiling, used without a base and as a cap. Anyone may lower it; raising it needs a raise record. */
  fallback: number;
  cwd?: string;
  /** Injected in probes; defaults to {@link resolveRatchetBase}. */
  base?: string | null;
};

export function judgeRatchet(spec: RatchetSpec): RatchetJudgement {
  const cwd = spec.cwd ?? process.cwd();
  const base = spec.base === undefined ? resolveRatchetBase(cwd) : spec.base;
  const raises = readRaises(cwd).filter((r) => r.gate === spec.gate);
  const absolute = spec.fallback + raises.reduce((sum, r) => sum + r.raise, 0);
  const current = spec.measure(cwd);

  let atBase: number | null = null;
  let added: Raise[] = [];
  if (base !== null) {
    try {
      atBase = spec.measure(materializeBase(base, spec.reads, cwd));
    } catch {
      atBase = null;
    }
    if (atBase !== null) {
      const landed = raiseKeysAt(base, cwd);
      added = raises.filter((r) => !landed.has(raiseKey(r.file)));
    }
  }
  const relative = atBase === null ? Infinity : atBase + added.reduce((sum, r) => sum + r.raise, 0);
  const ceiling = Math.min(relative, absolute);

  const lines = [
    atBase === null
      ? `no merge base to compare with — judged against the absolute ceiling ${absolute}`
      : `merge base ${base!.slice(0, 9)} measures ${atBase}; this change measures ${current}`,
    ...added.map((r) => `  +${r.raise} allowed by ${r.file}`),
    `To grow deliberately, add ${RAISES_DIR}/${spec.gate}/<slug>.json with`,
    `{ "gate": "${spec.gate}", "raise": <n>, "why": "<the sentence a reviewer needs>" }.`,
  ];
  return { gate: spec.gate, current, ceiling, base, atBase, added, absolute, explain: lines.join("\n") };
}
