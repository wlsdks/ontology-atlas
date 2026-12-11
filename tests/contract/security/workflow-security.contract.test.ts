import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { QUEUE_LABEL } from "../../../scripts/lib/landing/landing-train.mjs";

/**
 * Gates against the paths by which a public repository loses its CI credentials: signing and
 * notarisation secrets live in Actions secrets, and the boundary is how the workflows are written.
 */

const WORKFLOW_DIR = join(process.cwd(), ".github/workflows");

function workflows(): { name: string; source: string }[] {
  return readdirSync(WORKFLOW_DIR)
    .filter((name) => name.endsWith(".yml") || name.endsWith(".yaml"))
    .map((name) => ({ name, source: readFileSync(join(WORKFLOW_DIR, name), "utf-8") }));
}

/** Does the `on:` block carry this trigger? Comments are not counted. */
function hasTrigger(source: string, trigger: string): boolean {
  return new RegExp(`^\\s{2}${trigger}:`, "m").test(source.replace(/^\s*#.*$/gm, ""));
}

const SECRETS = /\bsecrets\b/i;
const INPUTS = /\binputs\b/i;
const WHOLE_SECRET = /^secrets\.[A-Za-z_][A-Za-z0-9_]*$/;

function triggerShapeProblem(source: string): string | null {
  const lines = source.replace(/^\s*#.*$/gm, "").split("\n");
  const at = lines.findIndex((line) => /^on\b/.test(line));
  if (at < 0) return "no top-level on:";
  if (lines[at] !== "on:") return `not a bare on: line: ${lines[at]}`;
  const block: string[] = [];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() === "") continue;
    if (!line.startsWith(" ")) break;
    block.push(line);
  }
  const bad = block.find((line, i) => !/^ {2}[a-z_]+:/.test(line) && (i === 0 || !/^ {4,}\S/.test(line)));
  if (block.length === 0) return "on: lists no trigger";
  return bad === undefined ? null : `not a two-space trigger key: ${bad.trim()}`;
}

function shellHeaderProblems(source: string): string[] {
  const lines = source.split("\n");
  const problems: string[] = [];
  lines.forEach((line, i) => {
    const key = /^( *)(- )?(?:run|script):(.*)$/.exec(line);
    if (!key) return;
    const value = key[3].trim();
    if (/^[|>]/.test(value)) {
      if (!/^[|>][+-]?(?:\s+#.*)?$/.test(value)) problems.push(line.trim());
      return;
    }
    const next = lines.slice(i + 1).find((later) => later.trim() !== "" && !/^\s*#/.test(later));
    const continued = next !== undefined && /^ */.exec(next)![0].length > key[1].length + (key[2] ? 2 : 0);
    const openQuote = /^["']/.test(value) && (value.length < 2 || !value.endsWith(value[0]));
    if (value === "" || continued || openQuote) problems.push(line.trim());
  });
  return problems;
}

const hexEscapes = (source: string): string[] => source.match(/\\[xuU][0-9A-Fa-f]+/g) ?? [];

function escapePattern(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One job's exact indentation boundary. A YAML string check with the wrong range is a false green. */
function jobBlock(source: string, jobName: string): string {
  const marker = new RegExp(`^  ${escapePattern(jobName)}:\\s*$`, "m");
  const match = marker.exec(source);
  if (!match) throw new Error(`workflow job not found: ${jobName}`);
  const start = match.index;
  const afterStart = source.slice(start + match[0].length);
  const next = /^  [A-Za-z0-9_-]+:\s*$/m.exec(afterStart);
  return source.slice(start, next ? start + match[0].length + next.index : source.length);
}

/**
 * The part of a job that declares **who it runs as**: everything before `steps:`, or
 * before the job-level `uses:` of a reusable-workflow call (four spaces; a step's is
 * six), so `writePermissionsByJob` audits callers too.
 */
function jobHeader(source: string, jobName: string): string {
  const block = jobBlock(source, jobName);
  const body = /\n    (?:steps|uses):/.exec(block);
  if (!body) throw new Error(`workflow job body not found: ${jobName}`);
  return block.slice(0, body.index);
}

/** Every `${{ … }}` body; literals blanked (they may hold `}}`), escapes read as spaces. */
function expressions(source: string): string[] {
  const found: string[] = [];
  let at = source.indexOf("${{");
  while (at >= 0) {
    let i = at + 3;
    let body = "";
    while (i < source.length && !source.startsWith("}}", i)) {
      if (source[i] === "\\") {
        body += " ";
        i += 2;
        continue;
      }
      if (source[i] !== "'") {
        body += source[i];
        i += 1;
        continue;
      }
      i += 1;
      while (i < source.length && !(source[i] === "'" && source[i + 1] !== "'")) i += source[i] === "'" ? 2 : 1;
      i += 1;
      body += "''";
    }
    found.push(body.trim());
    at = source.indexOf("${{", i + 2);
  }
  return found;
}

/** Each `run:` and `script:` value, inline or block. */
function shellScripts(source: string): string[] {
  const lines = source.split("\n");
  const scripts: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const key = /^( *)(- )?(?:run|script):\s*(.*)$/.exec(lines[i]);
    if (!key) continue;
    if (!/^[|>][+-]?\s*$/.test(key[3])) {
      scripts.push(key[3]);
      continue;
    }
    const indent = key[1].length + (key[2] ? 2 : 0);
    const body: string[] = [];
    while (i + 1 < lines.length && (lines[i + 1].trim() === "" || /^ */.exec(lines[i + 1])![0].length > indent)) {
      body.push(lines[i + 1]);
      i += 1;
    }
    scripts.push(body.join("\n"));
  }
  return scripts;
}

const readsSecretOnPullRequest = (source: string): boolean =>
  hasTrigger(source, "pull_request") &&
  (expressions(source).some((body) => SECRETS.test(body)) || /^\s+secrets:/m.test(source));
const readsSecretIndirectly = (source: string): boolean =>
  expressions(source).some((body) => SECRETS.test(body) && !WHOLE_SECRET.test(body)) ||
  /^\s+secrets:\s*inherit\b/m.test(source);
const interpolatesInputInShell = (source: string): boolean =>
  shellScripts(source).some((script) => expressions(script).some((body) => INPUTS.test(body)));

const UNNAMED = "<unnamed step>";
const stepsOf = (source: string): string[] => source.split(/(?=^ {6}- )/m).filter((step) => step.startsWith("      - "));
const stepName = (step: string): string => /^ {6}- name: (.+)/.exec(step)?.[1].trim() ?? UNNAMED;

/** Text outside a step (workflow `env`, a job header) reaches every step under it, so it is reported, not dropped. */
function stepNamesUsingSecret(source: string, secretName: string): string[] {
  return source
    .split(/(?=^ {6}- )|(?=^ {2}[A-Za-z0-9_-]+:\s*$)/m)
    .filter((chunk) => chunk.includes(`secrets.${secretName}`))
    .map((chunk) => (chunk.startsWith("      - ") ? stepName(chunk) : "<unscoped>"));
}

const keysAt = (source: string, indent: number): string[] =>
  [...source.matchAll(new RegExp(`^ {${indent}}(?:- )?([a-z-]+):`, "gm"))].map((match) => match[1]);

function writePermissionsByJob(source: string): Record<string, string[]> {
  const jobsStart = source.indexOf("\njobs:\n");
  if (jobsStart < 0) throw new Error("workflow jobs block not found");
  const jobsSource = source.slice(jobsStart + 1);
  const names = [...jobsSource.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map((match) => match[1]);
  const writes: Record<string, string[]> = {};
  for (const name of names) {
    const permissions = /^    permissions:\n((?:      .*\n?)*)/m.exec(jobHeader(source, name))?.[1];
    const keys = permissions
      ? [...permissions.matchAll(/^      ([A-Za-z0-9-]+): write$/gm)].map((match) => match[1])
      : [];
    if (keys.length > 0) writes[name] = keys;
  }
  return writes;
}

describe("workflow security contract", () => {
  const all = workflows();

  it("finds the workflows to scan", () => {
    expect(all.length).toBeGreaterThan(3);
  });

  it("reads every workflow only in the shapes these scans understand", () => {
    const problems = all.flatMap(({ name, source }) => [
      ...[triggerShapeProblem(source)].filter((problem) => problem !== null).map((problem) => `${name}: ${problem}`),
      ...shellHeaderProblems(source).map((header) => `${name}: shell header ${header}`),
      ...hexEscapes(source).map((escape) => `${name}: YAML escape ${escape}`),
    ]);
    expect(problems).toEqual([]);
  });

  it("flags each known way around these scans", () => {
    const shaped = (source: string) =>
      triggerShapeProblem(source) !== null || shellHeaderProblems(source).length > 0 || hexEscapes(source).length > 0;
    const secretStep = "jobs:\n  a:\n    steps:\n      - run: x\n        env:\n          T: ${{ secrets.T }}\n";
    const planted: [string, (source: string) => boolean, string][] = [
      ["toJSON(secrets)", readsSecretIndirectly, "env:\n  X: ${{ toJSON(secrets) }}\n"],
      ["an upper-case context", readsSecretIndirectly, "env:\n  X: ${{ toJSON(SECRETS) }}\n"],
      ["an escape before the name", readsSecretIndirectly, 'env:\n  X: "${{ toJSON(\\tsecrets) }}"\n'],
      ["a hex escape spelling the braces", shaped, 'on:\n  push:\nenv:\n  X: "$\\x7B{ toJSON(secrets) }}"\n'],
      ["a hex escape inside the name", shaped, 'on:\n  push:\nenv:\n  X: "${{ toJSON(\\x73ecrets) }}"\n'],
      ["a two-space pull_request trigger", readsSecretOnPullRequest, `on:\n  pull_request:\n${secretStep}`],
      ["four-space triggers", shaped, `on:\n    pull_request:\n${secretStep}`],
      ["triggers as a sequence", shaped, `on:\n  - push\n  - pull_request\n${secretStep}`],
      ["triggers as a flow mapping", shaped, `on: {pull_request: {branches: [main]}}\n${secretStep}`],
      ["inputs.tag", interpolatesInputInShell, '      - run: echo "${{ inputs.tag }}"\n'],
      ["an indexed input", interpolatesInputInShell, "      - run: echo \"${{ inputs['tag'] }}\"\n"],
      ["an indexed event input", interpolatesInputInShell, "      - run: echo \"${{ github.event.inputs['tag'] }}\"\n"],
      ["toJSON(inputs)", interpolatesInputInShell, "      - run: echo '${{ toJSON(inputs) }}'\n"],
      ["an upper-case input context", interpolatesInputInShell, '      - run: echo "${{ INPUTS.tag }}"\n'],
      ["an indentation indicator", shaped, 'on:\n  push:\n      - run: |2\n          echo "${{ inputs.tag }}"\n'],
      ["a value on the next line", shaped, 'on:\n  push:\n      - run:\n          echo "${{ inputs.tag }}"\n'],
      ["a plain value continued", shaped, 'on:\n  push:\n      - run: echo a\n          && echo "${{ inputs.tag }}"\n'],
    ];
    expect(planted.filter(([, caught, source]) => !caught(source)).map(([label]) => label)).toEqual([]);
    const clean = "on:\n  push:\njobs:\n  a:\n    steps:\n      - run: echo \"$TAG\"\n        env:\n          TAG: ${{ inputs.tag }}\n";
    expect([shaped(clean), readsSecretIndirectly(clean), interpolatesInputInShell(clean)]).toEqual([false, false, false]);
  });

  it("does not use pull_request_target", () => {
    // This is the canonical open-source secret-exfiltration path: it **runs the fork's
    // code** while handing it the base repository's secrets and a write-scoped token.
    // It precisely defeats GitHub's default protection that fork PRs receive no
    // secrets.
    const offenders = all.filter(({ source }) => hasTrigger(source, "pull_request_target"));
    expect(offenders.map((w) => w.name)).toEqual([]);
  });

  it("a workflow that runs on pull_request does not reference secrets", () => {
    // Fork PRs receive empty secrets, so the reference is meaningless — and worse, it
    // signals "this workflow touches credentials". Not touching them is the contract.
    const offenders = all.filter(({ source }) => readsSecretOnPullRequest(source)).map((w) => w.name);
    expect(offenders).toEqual([]);
  });

  it("names every secret whole, so each one a workflow reads is visible by name", () => {
    // Blocks toJSON(secrets), secrets['X'], format(…, secrets.X) and secrets: inherit.
    const bodies = all.flatMap(({ name, source }) => expressions(source).map((body) => ({ name, body })));
    expect(bodies.length, "no expression found: this scan would pass vacuously").toBeGreaterThan(100);
    const indirect = bodies
      .filter(({ body }) => SECRETS.test(body) && !WHOLE_SECRET.test(body))
      .map(({ name, body }) => `${name}: \${{ ${body} }}`);
    const inherited = all.filter(({ source }) => /^\s+secrets:\s*inherit\b/m.test(source)).map((w) => w.name);
    expect([...indirect, ...inherited]).toEqual([]);
    expect(expressions("${{ format('{0}}', secrets.X) }}")).toEqual(["format('', secrets.X)"]);
  });

  it("keeps workflow inputs out of shell source", () => {
    // An input is caller-chosen text: through `env:` it is an argument, inlined it is code.
    const scripts = all.flatMap(({ name, source }) => shellScripts(source).map((script) => ({ name, script })));
    expect(scripts.length, "no run: or script: body found").toBeGreaterThan(100);
    expect(shellScripts("      - run: |\n          a\n\n          b\n        env:\n")).toEqual(["          a\n\n          b"]);
    const offenders = scripts
      .filter(({ script }) => expressions(script).some((body) => INPUTS.test(body)))
      .map(({ name, script }) => `${name}: ${script.trim().split("\n")[0]}`);
    expect(offenders).toEqual([]);
  });

  it("does not put strings an attacker can edit into the shell as they are", () => {
    // Script injection — PR title, body, branch name, and commit message are **chosen
    // by whoever opened the fork.** Expanding them directly inside `run:` turns them
    // into arbitrary shell commands. SHAs and numbers are generated by GitHub, so they
    // are safe, and those are what we use.
    const dangerous = [
      String.raw`github\.head_ref`,
      String.raw`github\.event\.pull_request\.title`,
      String.raw`github\.event\.pull_request\.body`,
      String.raw`github\.event\.pull_request\.head\.ref`,
      String.raw`github\.event\.pull_request\.head\.label`,
      String.raw`github\.event\.issue\.title`,
      String.raw`github\.event\.issue\.body`,
      String.raw`github\.event\.comment\.body`,
      String.raw`github\.event\.head_commit\.message`,
      String.raw`github\.event\.head_commit\.author`,
    ];
    const pattern = new RegExp(String.raw`\$\{\{\s*(${dangerous.join("|")})`, "m");

    const offenders = all
      .filter(({ source }) => pattern.test(source))
      .map((w) => w.name);
    expect(offenders).toEqual([]);
  });

  it("signing credentials are used only inside the protected release workflow", () => {
    // Apple certificates and the updater private key are needed only for releases. Once
    // another workflow references them, the exposure widens to that workflow's
    // triggers.
    const credentials = /\$\{\{\s*secrets\.(APPLE_|TAURI_SIGNING_)/;
    const offenders = all
      .filter(({ source }) => credentials.test(source))
      .filter(({ name }) => name !== "release-macos.yml")
      .map((w) => w.name);
    expect(offenders).toEqual([]);
  });

  it("the release fetches the DMG layout tool before the signing identity is on the runner", () => {
    // After the import the keychain is unlocked and the notary key is on disk, so the packaging
    // run must find the pinned writer already installed (scripts/desktop/package-macos-dmg.mjs).
    const lines = all
      .find((w) => w.name === "release-macos.yml")!
      .source.split("\n")
      .filter((line) => !/^\s*#/.test(line));
    const prepare = lines.findIndex((line) => /run: node scripts\/desktop\/package-macos-dmg\.mjs --prepare\s*$/.test(line));
    const importStep = lines.findIndex((line) => /- name: Import Apple Developer ID certificate\s*$/.test(line));
    expect(prepare, "the release workflow prepares the DMG layout tool").toBeGreaterThan(-1);
    expect(importStep, "the release workflow imports the signing certificate").toBeGreaterThan(-1);
    expect(prepare).toBeLessThan(importStep);
  });

  it("the release workflow starts only by a manual dispatch from the protected default branch", () => {
    const release = all.find((w) => w.name === "release-macos.yml");
    expect(release).toBeDefined();
    // A tag push runs the workflow file from the commit that tag points at, so the
    // source gate itself becomes tag-selectable and stops being a trust boundary for
    // the signing secrets.
    expect(hasTrigger(release!.source, "pull_request")).toBe(false);
    expect(hasTrigger(release!.source, "pull_request_target")).toBe(false);
    expect(hasTrigger(release!.source, "push")).toBe(false);
    expect(hasTrigger(release!.source, "workflow_dispatch")).toBe(true);
    expect(release!.source).toMatch(/workflow_dispatch:\n\s+inputs:\n\s+tag:/);
    expect(release!.source).toMatch(/^run-name: Release Desktop \$\{\{ inputs\.tag \}\}$/m);
  });

  it("the signing job uses only the release-signing environment and a SHA approved on the default branch", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    const admission = jobBlock(release, "admit-release");
    expect(jobHeader(release, "admit-release")).not.toMatch(/environment:/);
    expect(admission).toContain("DISPATCH_EVENT: ${{ github.event_name }}");
    expect(admission).toContain("DISPATCH_REF: ${{ github.ref }}");
    expect(admission).toContain("DISPATCH_REF_TYPE: ${{ github.ref_type }}");
    expect(admission).toContain("WORKFLOW_SHA: ${{ github.workflow_sha }}");
    expect(admission).toContain('[[ "$DISPATCH_REF" == "refs/heads/main" ]]');
    expect(admission).toContain('[[ "$WORKFLOW_SHA" == "$DISPATCH_SHA" ]]');
    expect(admission).toContain("ref: ${{ github.sha }}");
    expect(admission).toContain("persist-credentials: false");
    expect(admission).toContain("--mode=admit");
    expect(admission).toContain('--tag="$RELEASE_TAG"');
    expect(admission).toContain('--sha="$RELEASE_SHA"');
    expect(admission).toContain("release_sha=");
    expect(admission).toContain("release_tag=");
    expect(admission).not.toMatch(/\$\{\{\s*secrets\./);

    for (const jobName of ["sign-macos", "build-windows"]) {
      const header = jobHeader(release, jobName);
      const block = jobBlock(release, jobName);
      expect(header, `${jobName} admission dependency`).toMatch(/needs:\s*\[?admit-release\b/);
      expect(header, `${jobName} secret environment`).toMatch(/environment:\s*release-signing/);
      expect(block, `${jobName} trusted checkout`).toContain(
        "ref: ${{ needs.admit-release.outputs.release_sha }}",
      );
    }

    for (const jobName of ["stage-macos", "publish-macos"]) {
      expect(jobBlock(release, jobName), `${jobName} trusted checkout`).toContain(
        "ref: ${{ needs.admit-release.outputs.release_sha }}",
      );
    }

    const stage = jobBlock(release, "stage-macos");
    expect(stage).toContain("tag_name: ${{ needs.admit-release.outputs.release_tag }}");
    expect(stage).not.toContain("target_commitish:");
    const pin = "desktop:release-source -- --mode=pin";
    expect(stage.indexOf(pin)).toBeGreaterThan(-1);
    expect(stage.indexOf(pin)).toBeLessThan(stage.indexOf("softprops/action-gh-release"));
    const publish = jobBlock(release, "publish-macos");
    const edit = publish.indexOf("gh release edit");
    expect(edit).toBeGreaterThan(-1);
    expect(publish.indexOf(pin)).toBeGreaterThan(-1);
    expect(publish.indexOf(pin)).toBeLessThan(edit);
    expect(publish.indexOf(pin, edit)).toBeGreaterThan(edit);
  });

  it("restores no build cache in the release, since a main-scope entry would reach what it signs and ships", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source.replace(/^\s*#.*$/gm, "");
    expect(release).not.toMatch(/uses:\s*(Swatinem\/rust-cache|actions\/cache|mozilla-actions\/sccache-action)@/);
    expect(release).not.toMatch(/^\s+cache(-dependency-path)?:\s*\S/m);
  });

  it("runs the CI gate beside the builds without secrets or writes, and staging still waits for it", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    for (const jobName of ["require-green-ci", "build-mcp-programs"]) {
      const header = jobHeader(release, jobName);
      const block = jobBlock(release, jobName);
      expect(header, `${jobName} admission dependency`).toMatch(/needs:\s*admit-release/);
      expect(header, `${jobName} must stay outside the secret environment`).not.toMatch(/environment:/);
      expect(header.match(/^      [a-z-]+: write$/gm) ?? [], `${jobName} must not write`).toEqual([]);
      expect(expressions(block).filter((body) => SECRETS.test(body))).toEqual([]);
      expect(block, `${jobName} trusted checkout`).toContain("ref: ${{ needs.admit-release.outputs.release_sha }}");
      expect(block).toMatch(/^\s+persist-credentials: false$/m);
    }

    // `always()` in the staging condition turns a failed need into a skipped check unless
    // the condition names that need, so every needed job must be required by name.
    const stage = jobHeader(release, "stage-macos");
    const needed = /^    needs: \[(.+)\]$/m.exec(stage)![1].split(",").map((name) => name.trim());
    expect(needed).toEqual([
      "admit-release",
      "require-green-ci",
      "check-release-credentials",
      "build-macos",
      "sign-macos",
      "build-windows",
      "build-mcp-programs",
      "sign-macos-mcp-program",
      "audit-rust",
    ]);
    const condition = /^    if: (.+)$/m.exec(stage)![1];
    for (const job of needed) {
      expect(condition, `staging does not require ${job}`).toContain(`needs.${job}.result == 'success'`);
    }
  });

  it("the Intel macOS program in the .mcpb is the one sign-macos-mcp-program signed and notarized", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    const signing = jobBlock(release, "sign-macos-mcp-program");
    expect(jobHeader(release, "sign-macos-mcp-program")).toMatch(/environment: release-signing/);
    expect(signing).toContain("name: ontology-atlas-mcp-program-macos-x64\n");
    expect(signing).toContain("sign-macos-mcp-program.mjs");
    expect(signing).toContain("name: ontology-atlas-mcp-program-macos-x64-signed");
    // The staging job feeds the bundle from the signed artifact alone; the unsigned one is never read.
    const stage = jobBlock(release, "stage-macos");
    expect(stage).toContain("name: ontology-atlas-mcp-program-macos-x64-signed");
    expect(stage).not.toMatch(/name: ontology-atlas-mcp-program-macos-x64\n/);
  });

  it("keeps every signing secret out of the Windows job, which ships no in-app update", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    const windows = jobBlock(release, "build-windows");
    expect(windows).toContain("- name: Build Windows NSIS installer\n        run: pnpm desktop:build:windows\n");
    expect(expressions(windows).filter((body) => SECRETS.test(body))).toEqual([]);
  });

  it("a macOS direct-download release fails without signing and notarization credentials", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    const build = jobBlock(release, "sign-macos");

    expect(build).toMatch(
      /- name: Require signed release credentials\n(?:        env:[\s\S]*?)?        run: pnpm desktop:release-secrets/,
    );
    expect(build).toMatch(
      /- name: Sign and notarize release artifact\n        run: pnpm desktop:release-artifact -- --phase=sign\n/,
    );
    expect(build).not.toContain("desktop:release-artifact:unsigned");
    expect(build).not.toContain("steps.signing.outputs.signed");
    expect(build).not.toContain("UNSIGNED build");
  });

  it("builds the macOS app in a job that holds no secret, and signs the bundle that job archived", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    const build = jobBlock(release, "build-macos");
    const buildHeader = jobHeader(release, "build-macos");
    expect(build).toContain("- name: Build release app bundle\n        run: pnpm desktop:release-artifact -- --phase=build\n");
    expect(buildHeader, "the build must stay outside the secret environment").not.toMatch(/environment:/);
    expect(buildHeader).toMatch(/needs:\s*admit-release/);
    expect(build).toContain("ref: ${{ needs.admit-release.outputs.release_sha }}");
    expect(expressions(build).filter((body) => SECRETS.test(body))).toEqual([]);
    expect(build).not.toContain("security import");
    expect(build).toContain("unsigned_sha256: ${{ steps.archive.outputs.sha256 }}");

    const sign = jobBlock(release, "sign-macos");
    const at = (marker: string) => sign.indexOf(marker);
    expect(jobHeader(release, "sign-macos")).toMatch(/needs: \[admit-release, check-release-credentials, build-macos\]/);
    for (const [job, block] of [["build-macos", build], ["sign-macos", sign]]) {
      expect(stepsOf(block).length, `${job} steps were not read`).toBeGreaterThan(8);
      expect(stepsOf(block).map(stepName), `${job} has a step no check can place by name`).not.toContain(UNNAMED);
    }
    for (const buildCode of ["--phase=build", "pnpm build", "tauri build", "cargo ", "mcp:build-binary", "setup-bun", "rust-toolchain"]) {
      expect(sign, `sign-macos runs build code beside the signing identity: ${buildCode}`).not.toContain(buildCode);
    }
    expect(sign).toContain("UNSIGNED_SHA256: ${{ needs.build-macos.outputs.unsigned_sha256 }}");
    const digestCheck = 'echo "${UNSIGNED_SHA256}  ${ARCHIVE}" | shasum -a 256 --check --strict';
    expect(at(digestCheck)).toBeGreaterThan(-1);
    expect(at(digestCheck), "the archive is unpacked before its digest is checked").toBeLessThan(at('/usr/bin/tar -xf "$ARCHIVE"'));
    expect(at('/usr/bin/tar -xf "$ARCHIVE"')).toBeLessThan(at("- name: Import Apple Developer ID certificate"));
    expect(at("- name: Import Apple Developer ID certificate")).toBeLessThan(at("--phase=sign"));

    // The unsigned hand-off must not match the pattern publishing downloads wholesale.
    const publishPattern = /pattern: (\S+)\*/.exec(jobBlock(release, "publish-macos"))![1];
    const unsignedName = /name: (ontology-atlas-unsigned-\S+)/.exec(sign)![1];
    expect(unsignedName.startsWith(publishPattern)).toBe(false);

    const importStep = sign.slice(at("- name: Import Apple Developer ID certificate"), at("- name: Sign and notarize"));
    const importLine = importStep.split("\n").find((line) => line.includes("security import"))!;
    expect(importLine).toContain("-T /usr/bin/codesign");
    expect(importLine).not.toMatch(/\s-A\s/);
    const afterImport = importStep.slice(importStep.indexOf(importLine) + importLine.length).split("\n");
    expect(afterImport.find((line) => line.trim() !== "")?.trim(), "the .p12 outlives its import").toBe(
      'rm -f "$CERTIFICATE_PATH"',
    );
  });

  it("checks the signing credentials beside the build in a job that runs one repository script", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    const header = jobHeader(release, "check-release-credentials");
    const block = jobBlock(release, "check-release-credentials");
    expect(header).toMatch(/^    needs: admit-release$/m);
    expect(header).toMatch(/^    environment: release-signing$/m);
    expect(header).toMatch(/^    runs-on: ubuntu-latest$/m);
    expect(header).not.toMatch(/^    permissions:/m);
    expect(expressions(header).filter((body) => SECRETS.test(body))).toEqual([]);

    expect(keysAt(block, 4), "a key such as container or services changes where the job runs").toEqual([
      "name",
      "needs",
      "environment",
      "runs-on",
      "timeout-minutes",
      "steps",
    ]);

    const steps = stepsOf(block);
    expect(steps.map(stepName)).toEqual(["Checkout", "Setup Node.js", "Check release credentials early"]);
    expect(steps[0]).toContain("ref: ${{ needs.admit-release.outputs.release_sha }}");
    expect(steps[0]).toMatch(/^\s+persist-credentials: false$/m);
    expect(steps.filter((step) => expressions(step).some((body) => SECRETS.test(body))).map(stepName)).toEqual([
      "Check release credentials early",
    ]);
    const stepKeys = (step: string) => [...step.matchAll(/^ {6}- ([a-z-]+):|^ {8}([a-z-]+):/gm)].map((match) => match[1] ?? match[2]);
    expect(steps.map(stepKeys), "a key such as shell changes what a step runs").toEqual([
      ["name", "uses", "with"],
      ["name", "uses", "with"],
      ["name", "env", "run"],
    ]);
    const script = "scripts/desktop-release/check-macos-release-secrets.mjs";
    expect([...block.matchAll(/^ {8}run: ?(.*)$/gm)].map((match) => match[1])).toEqual([`node ${script}`]);
    expect([...block.matchAll(/^ {8}uses: ([^@\s]+)@/gm)].map((match) => match[1])).toEqual([
      "actions/checkout",
      "actions/setup-node",
    ]);
    for (const marker of ["install", "pnpm", "npm ", "--phase=build", "tauri build", "cargo ", "mcp:build-binary", "setup-bun", "rust-toolchain"]) {
      expect(block.replace(/^\s*#.*$/gm, ""), `the job that holds every signing secret runs ${marker}`).not.toContain(marker);
    }

    // No install is safe only while the script needs nothing installed and starts nothing.
    const read = (file: string) => readFileSync(join(WORKFLOW_DIR, "../..", file), "utf8");
    const imports = (file: string) => [...read(file).matchAll(/(?:from|import)\s*["']([^"']+)["']/g)].map((match) => match[1]);
    expect(imports(script)).toEqual(["../lib/desktop-release/notary-credentials.mjs"]);
    for (const file of [script, "scripts/lib/desktop-release/notary-credentials.mjs"]) {
      expect(read(file), `${file} loads a module at run time or starts a process`).not.toMatch(/child_process|\bimport\s*\(|\brequire\s*\(/);
    }
    expect(imports("scripts/lib/desktop-release/notary-credentials.mjs")).toEqual([]);

    expect(jobHeader(release, "sign-macos"), "signing starts without the early check").toContain("check-release-credentials");
    expect(jobBlock(release, "sign-macos"), "the gate beside the identity is gone").toContain("run: pnpm desktop:release-secrets");
  });

  it("keeps the token out of git config wherever a job can write or holds a secret", () => {
    let guarded = 0;
    const offenders: string[] = [];
    for (const { name, source } of all) {
      const workflowWrites = /: write\s*$/m.test(/^permissions:\n((?: {2}.*\n?)*)/m.exec(source)?.[1] ?? "");
      const jobsSource = source.slice(source.indexOf("\njobs:\n") + 1);
      for (const job of [...jobsSource.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map((match) => match[1])) {
        const header = jobHeader(source, job);
        const block = jobBlock(source, job);
        const writes = /^    permissions:/m.test(header) ? job in writePermissionsByJob(source) : workflowWrites;
        if (!writes && !expressions(block).some((body) => SECRETS.test(body))) continue;
        for (const step of block.split(/(?=^      - (?:name|uses):)/m).filter((s) => s.includes("actions/checkout@"))) {
          guarded += 1;
          if (!/^\s+persist-credentials: false$/m.test(step)) offenders.push(`${name}:${job}`);
        }
      }
    }
    expect(guarded, "no guarded checkout found").toBeGreaterThanOrEqual(5);
    expect(offenders).toEqual([]);
  });

  it("checks every downloaded binary's SHA-256 strictly, so a malformed hash line fails", () => {
    // Without `--strict`, macOS's BSD `sha256sum -c` exits 0 on a line it cannot parse,
    // such as an empty pinned hash, and the unverified binary runs.
    const loose = all.flatMap(({ name, source }) =>
      source
        .replace(/^\s*#.*$/gm, "")
        .split("\n")
        .filter((line) => /\bsha256sum\b[^\n]*(?:\s-c\b|--check\b)/.test(line) && !/--strict\b/.test(line))
        .map((line) => `${name}: ${line.trim()}`),
    );
    expect(loose).toEqual([]);
  });

  it("audits Rust from the lockfile alone, with a verified binary and no write token", () => {
    // The audit needs no GitHub token: cargo audit itself fails the job. A job that
    // regains `checks: write` would hand a token to whatever the audit step runs.
    const writers = all.flatMap(({ name, source }) =>
      Object.entries(writePermissionsByJob(source))
        .filter(([, keys]) => keys.includes("checks"))
        .map(([job]) => `${name}:${job}`),
    );
    expect(writers).toEqual([]);
    const audits = all.filter(({ source }) => /^  audit-rust:\s*$/m.test(source));
    expect(audits.map(({ name }) => name).sort()).toEqual(["release-macos.yml", "windows-beta-check.yml"]);
    for (const { name, source } of audits) {
      const block = jobBlock(source, "audit-rust");
      expect(block, name).toMatch(/sparse-checkout: src-tauri\/Cargo\.lock\n\s+sparse-checkout-cone-mode: false\n/);
      expect(block, name).not.toMatch(/\bpnpm\b|\bnode\b/);
      expect(block, name).toMatch(/CARGO_AUDIT_SHA256: [a-f0-9]{64}\n[\s\S]*sha256sum --check --strict/);
      expect(block, name).toContain("cargo audit --file src-tauri/Cargo.lock --deny unsound");
      expect(block, name).not.toMatch(/^\s+token:/m);
    }
  });

  it("publishing sits behind an approval environment", () => {
    // Blocks the structure where whoever pushes a tag also publishes. A release goes
    // public only after a person installs the draft and verifies it.
    const release = all.find((w) => w.name === "release-macos.yml")!;
    expect(release.source).toMatch(/environment:\s*release/);
  });

  it("release token write permission exists only in the jobs that really write", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;

    // The workflow default is read-only. If one job's need to write grants
    // contents/checks write to the whole build, the checkout, install, and test actions
    // receive the same token.
    expect(release).toMatch(/^permissions:\n  contents: read\s*$/m);
    expect(jobBlock(release, "build-macos")).not.toMatch(/^    permissions:/m);
    expect(jobBlock(release, "sign-macos")).not.toMatch(/^    permissions:/m);
    expect(jobBlock(release, "build-windows")).not.toMatch(/^    permissions:/m);
    expect(jobBlock(release, "audit-rust")).toMatch(
      /^    permissions:\n      contents: read\s*$/m,
    );
    expect(jobBlock(release, "stage-macos")).toMatch(
      /^    permissions:\n      contents: write\s*$/m,
    );
    expect(jobBlock(release, "publish-macos")).toMatch(
      /^    permissions:\n(?:      .+\n)*?      contents: write\s*$/m,
    );
    // `list-mcp-registry` is the one write that is not a write over this repository:
    // `id-token: write` mints the short-lived OIDC assertion the registry exchanges for
    // proof of namespace ownership. It is listed rather than exempted, so a job that
    // quietly gained `contents: write` beside it would still show up here.
    expect(writePermissionsByJob(release)).toEqual({
      "stage-macos": ["contents"],
      "publish-macos": ["contents"],
      "list-mcp-registry": ["id-token"],
      "attest-release": ["id-token", "attestations"],
    });
    // `attest-release` signs with an OIDC token, so it runs no code of this repository or its
    // dependencies: no checkout, no `run:`, only the official download and attestation actions.
    const attest = jobBlock(release, "attest-release");
    expect(jobHeader(release, "attest-release")).toMatch(/^    runs-on: ubuntu-latest$/m);
    expect(keysAt(attest, 4), "a key such as container or services changes where the job runs").toEqual([
      "name",
      "runs-on",
      "needs",
      "timeout-minutes",
      "permissions",
      "steps",
    ]);
    const attestStepKeys = (step: string) =>
      [...step.matchAll(/^ {6}- ([a-z-]+):|^ {8}([a-z-]+):/gm)].map((match) => match[1] ?? match[2]);
    expect(stepsOf(attest).map(attestStepKeys), "a key such as env or shell changes what a step runs").toEqual([
      ["name", "uses", "with"],
      ["name", "uses", "with"],
    ]);
    expect(attest).not.toMatch(/^\s+(- )?run:/m);
    expect([...attest.matchAll(/uses: (\S+)/g)].map((m) => m[1].split("@")[0])).toEqual([
      "actions/download-artifact",
      "actions/attest-build-provenance",
    ]);
    expect(jobHeader(release, "publish-macos")).toMatch(/needs: \[admit-release, stage-macos, attest-release\]/);

    // Pokes the helper itself so that a new job cannot slip past a check that only
    // knows the four existing names. The actual mapping assertions are just above.
    const synthetic = release.replace(
      "  build-macos:\n",
      "  unexpected-writer:\n    permissions:\n      contents: write\n    steps:\n      - run: true\n\n  build-macos:\n",
    );
    expect(writePermissionsByJob(synthetic)["unexpected-writer"]).toEqual(["contents"]);

    // The same poke in the reusable-workflow shape, which has no `steps:` to find.
    // Without this the helper could regress to steps-only and go green again, because
    // every job it then failed to read would simply be absent from the mapping.
    const syntheticCall = release.replace(
      "  build-macos:\n",
      "  unexpected-caller:\n    permissions:\n      contents: write\n    uses: ./.github/workflows/publish-mcp-registry.yml\n    with:\n      tag: v0.0.0\n\n  build-macos:\n",
    );
    expect(writePermissionsByJob(syntheticCall)["unexpected-caller"]).toEqual(["contents"]);
  });

  it("signing secrets are visible only in the release steps that need them", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    for (const jobName of ["admit-release", "check-release-credentials", "build-macos", "sign-macos", "sign-macos-mcp-program", "build-windows", "stage-macos", "publish-macos"]) {
      expect(jobHeader(release, jobName), `${jobName} job env`).not.toMatch(
        /\$\{\{\s*secrets\.(?:APPLE_|TAURI_SIGNING_)/,
      );
    }

    const expectedSteps: Record<string, string[]> = {
      APPLE_CERTIFICATE_P12_BASE64: ["Check release credentials early", "Require signed release credentials", "Import Apple Developer ID certificate", "Import Apple Developer ID certificate for the MCP program"],
      APPLE_CERTIFICATE_PASSWORD: ["Check release credentials early", "Require signed release credentials", "Import Apple Developer ID certificate", "Import Apple Developer ID certificate for the MCP program"],
      APPLE_API_KEY_P8_BASE64: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact", "Sign and notarize the Intel macOS MCP program"],
      APPLE_API_KEY_ID: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact", "Sign and notarize the Intel macOS MCP program"],
      APPLE_API_ISSUER_ID: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact", "Sign and notarize the Intel macOS MCP program"],
      TAURI_SIGNING_PRIVATE_KEY: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact"],
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact"],
    };

    for (const [secret, steps] of Object.entries(expectedSteps)) {
      expect(stepNamesUsingSecret(release, secret).sort(), secret).toEqual(steps.sort());
    }
    for (const legacy of ["APPLE_ID", "APPLE_APP_SPECIFIC_PASSWORD", "APPLE_TEAM_ID"]) {
      expect(stepNamesUsingSecret(release, legacy), `${legacy} must not remain in hosted release`).toEqual([]);
    }
  });

  it("the write-token job does not run or change repo code or main after the generated facts handoff", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    const publish = jobBlock(release, "publish-macos");
    const handoffAt = publish.indexOf(
      'cp src/views/download/model/macos-release.generated.ts "$RUNNER_TEMP/macos-release.generated.ts"',
    );
    expect(handoffAt).toBeGreaterThan(0);
    const afterHandoff = publish.slice(handoffAt);
    expect(afterHandoff).not.toMatch(/^\s*(?:pnpm|node)\b/m);
    expect(afterHandoff).not.toMatch(/\bgit\s+(?:switch|push)\b/);
  });

  it("Pages OIDC and deploy permission exist only in the deploy job", () => {
    const pages = all.find((w) => w.name === "deploy-pages.yml")!.source;
    expect(pages).toMatch(/^permissions:\n  contents: read\s*$/m);
    expect(jobBlock(pages, "build")).not.toMatch(/^    permissions:/m);
    expect(jobBlock(pages, "verify-hosted")).not.toMatch(/^    permissions:/m);
    expect(jobBlock(pages, "deploy")).toMatch(
      /^    permissions:\n      pages: write\n      id-token: write\s*$/m,
    );
    expect(writePermissionsByJob(pages)).toEqual({ deploy: ["pages", "id-token"] });
  });
});

/**
 * Landing contract as YAML: `ready_for_review` fires the one CI run, so a trigger without it never
 * runs a draft, and a missing draft guard burns a runner per draft push. `merge_group` is wired for a
 * future org-only merge queue; `windows-beta-check.yml` must not carry it.
 */
describe("landing: draft, ready_for_review, and the merge group", () => {
  const all = workflows();

  /**
   * The contexts `main` requires, as their job `name:` lines: `Required checks`, and the three lanes
   * it aggregates until branch protection names it alone.
   */
  const REQUIRED_CONTEXT_JOB_NAMES = [
    "Required checks",
    "Types · Lint · Docs",
    "Unit · Contract",
    "MCP",
  ];

  const producesRequiredContext = (source: string): boolean =>
    REQUIRED_CONTEXT_JOB_NAMES.some((name) => source.includes(`    name: ${name}\n`));

  /** Job names in a workflow, in file order. */
  function jobNames(source: string): string[] {
    const jobsAt = source.indexOf("\njobs:\n");
    if (jobsAt < 0) throw new Error("workflow jobs block not found");
    return [...source.slice(jobsAt + 1).matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map((match) => match[1]);
  }

  const DRAFT_GUARD = "github.event.pull_request.draft == false";

  it("finds exactly the one workflow that produces a required context", () => {
    // Idle-scan guard: if this ever reads empty, every assertion below
    // passes by measuring nothing.
    expect(all.filter((w) => producesRequiredContext(w.source)).map((w) => w.name).sort()).toEqual([
      "checks.yml",
    ]);
  });

  it("goes green only when the plan and every lane succeeded, never over a skipped one", () => {
    const checks = all.find((w) => w.name === "checks.yml")!.source;
    const header = jobHeader(checks, "required");
    expect(header).toContain("    name: Required checks\n");
    expect(header).toContain("    needs: [plan, gates, unit-required, mcp]\n");
    const job = jobBlock(checks, "required");
    for (const [variable, lane] of [["PLAN", "plan"], ["GATES", "gates"], ["UNIT", "unit-required"], ["MCP", "mcp"]]) {
      expect(job, `${lane} is not read`).toContain(`${variable}: \${{ needs.${lane}.result }}`);
      expect(job, `${lane} is not compared`).toContain(`=$${variable}"`);
    }
    // "not failure" would pass a skipped or cancelled lane.
    expect(job).toContain('if [ "${lane#*=}" != "success" ]; then');
    expect(job).toContain('if [ "$red" -ne 0 ]; then exit 1; fi');
  });

  /**
   * A push to `main` skips every lane when an earlier run passed every job on its tree, so the lookup
   * must be unable to write anything and must never decide a pull request's or a nightly run.
   */
  it("reuses a passing run's verdict only on a push, through a read-only token", () => {
    const checks = all.find((w) => w.name === "checks.yml")!.source;
    expect(checks).toMatch(/^permissions:\n  contents: read\n/m);
    const permissions = /^    permissions:\n((?:      .*\n?)*)/m.exec(jobHeader(checks, "plan"))?.[1] ?? "";
    expect(permissions.trim().split("\n").map((line) => line.trim()).sort()).toEqual([
      "actions: read",
      "checks: read",
      "contents: read",
      "pull-requests: read",
    ]);
    expect(checks.match(/^    permissions:/gm), "only the plan job widens the token").toHaveLength(1);
    const plan = jobBlock(checks, "plan");
    const find = plan.slice(plan.indexOf("      - name: Find a passing run of this tree\n"), plan.indexOf("      - name: Build impact plan\n"));
    expect(find).toContain("        if: github.event_name == 'push'\n");
    expect(find).toContain("node scripts/desktop/find-passing-run-of-tree.mjs");
    expect(checks.match(/find-passing-run-of-tree\.mjs/g), "a second lookup could skip lanes on its own").toHaveLength(1);
  });

  it("runs a required context on the merge group, and runs nothing else there", () => {
    for (const workflow of all) {
      expect(
        hasTrigger(workflow.source, "merge_group"),
        `${workflow.name}: a workflow that produces a required context must carry merge_group, `
          + "and one that produces none must not (merge_group takes no paths filter)",
      ).toBe(producesRequiredContext(workflow.source));
    }
  });

  it("lets a draft become ready, on every pull-request workflow", () => {
    const onPullRequest = all.filter(({ source }) => hasTrigger(source, "pull_request"));
    expect(onPullRequest.length).toBeGreaterThan(3);
    for (const workflow of onPullRequest) {
      // Without this activity type a draft marked ready fires nothing, and
      // `pnpm pr:land` waits out its whole timeout on contexts that will never
      // report.
      expect(workflow.source, `${workflow.name}: ready_for_review`).toMatch(
        /pull_request:\n(?:\s+#.*\n)*\s+types: \[[^\]]*ready_for_review[^\]]*\]/,
      );
    }
  });

  it("skips every job on a draft, so a draft costs no runner minute", () => {
    const onPullRequest = all.filter(({ source }) => hasTrigger(source, "pull_request"));
    for (const workflow of onPullRequest) {
      for (const job of jobNames(workflow.source)) {
        const header = jobHeader(workflow.source, job);
        expect(header, `${workflow.name}: job ${job} runs on a draft`).toContain(DRAFT_GUARD);
      }
    }
  });

  /**
   * `pnpm pr:land` labels a pull request it queues, and the train it joins runs every workflow on the
   * tree that lands. The queued pull request's own run repeated that work beside it on each push:
   * every landing of #4029 on 2026-11-28/29 ran Checks and the Windows workflow twice. A job that can
   * run on a pull request therefore skips one carrying the label; a train pull request never carries
   * it, and `pnpm pr:ci` asks for a run on a pull request that is not queued.
   */
  it("skips every job on a queued pull request, whose train runs the same checks", () => {
    const queued = `!contains(github.event.pull_request.labels.*.name, '${QUEUE_LABEL}')`;
    const onPullRequest = all.filter(({ source }) => hasTrigger(source, "pull_request"));
    let guarded = 0;
    for (const workflow of onPullRequest) {
      for (const job of jobNames(workflow.source)) {
        const header = jobHeader(workflow.source, job);
        // A job whose condition opens with another event never runs on a pull request.
        if (/if: \$\{\{ \(?github\.event_name (?:!= 'pull_request' &&|== 'push')/.test(header)) continue;
        expect(header, `${workflow.name}: job ${job} runs on a queued pull request`).toContain(queued);
        guarded += 1;
      }
    }
    expect(guarded).toBeGreaterThan(10);
  });

  it("plans a merge group from the merge group's own base, never from a branch name", () => {
    for (const workflow of all.filter((w) => producesRequiredContext(w.source))) {
      expect(workflow.source, `${workflow.name}: merge-group base`).toContain(
        "MERGE_GROUP_BASE_SHA: ${{ github.event.merge_group.base_sha }}",
      );
      expect(workflow.source, `${workflow.name}: merge-group base is used`).toContain(
        '--base="${MERGE_GROUP_BASE_SHA:-origin/$BASE_REF}"',
      );
    }
  });
});
