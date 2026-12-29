import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

import { successLine as linuxSuccessLine } from "../../../scripts/verify-linux/verify-linux-app-launch.mjs";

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
      // The trial of the hand needs the certificate, which lies in these secrets alone; the next test
      // holds what it may do with it.
      .filter(({ name }) => name !== "release-macos.yml" && name !== "hand-trial.yml")
      .map((w) => w.name);
    expect(offenders).toEqual([]);
  });

  it("signs one app with the hand by hand from main, with each secret in one job that installs nothing", () => {
    const { source } = all.find(({ name }) => name === "hand-trial.yml")!;
    const triggers = source.slice(source.indexOf("\non:\n"), source.indexOf("\npermissions:\n"));
    expect([...triggers.matchAll(/^ {2}(\S+):/gm)].map((match) => match[1])).toEqual(["workflow_dispatch"]);
    expect(source).toMatch(/^permissions:\n {2}contents: read\n\n/m);
    expect(writePermissionsByJob(source)).toEqual({});
    expect(source).not.toMatch(/write-all|gh release|continue-on-error/);

    const jobs = Object.fromEntries(["profile", "build", "sign"].map((job) => [job, jobBlock(source, job)]));
    expect(keysAt(source.slice(source.indexOf("\njobs:\n") + 7), 2)).toEqual(Object.keys(jobs));
    expect(jobHeader(source, "profile")).toContain("    if: ${{ github.ref == 'refs/heads/main' && (inputs.with_profile || inputs.profile_only) }}\n");
    expect(jobHeader(source, "build")).toContain("    if: ${{ github.ref == 'refs/heads/main' && !inputs.profile_only }}\n");
    // The build runs on main alone, and a profile that was asked for and failed signs nothing.
    expect(jobHeader(source, "sign")).toMatch(/^    needs: \[profile, build\]$/m);
    expect(jobHeader(source, "sign")).toContain("needs.build.result == 'success' && needs.profile.result == (inputs.with_profile && 'success' || 'skipped')");

    const api = ["APPLE_API_KEY_P8_BASE64", "APPLE_API_KEY_ID", "APPLE_API_ISSUER_ID"];
    const certificate = ["APPLE_CERTIFICATE_P12_BASE64", "APPLE_CERTIFICATE_PASSWORD"];
    const named = (block: string) => [...new Set(secretsIn(block))].sort();
    const secrets = (names: string[]) => names.map((name) => `secrets.${name}`).sort();
    expect(named(jobs.profile)).toEqual(secrets(api));
    expect(named(jobs.build)).toEqual([]);
    expect(named(jobs.sign)).toEqual(secrets(certificate));
    expect(named(source)).toEqual(secrets([...api, ...certificate]));
    for (const name of api) {
      expect(stepNamesUsingSecret(source, name)).toEqual(["Find or make the profile and check that it fits"]);
    }
    for (const name of certificate) expect(stepNamesUsingSecret(source, name)).toEqual(["Import Apple Developer ID certificate"]);

    expect(jobs.build).not.toMatch(/environment:/);
    for (const job of ["profile", "sign"]) {
      expect(jobs[job]).toMatch(/^    environment: release-signing$/m);
      expect(shellScripts(jobs[job]).join("\n"), `${job} installs something beside a secret`).not.toMatch(/\b(?:pnpm|npm|npx|corepack|pip|brew|cargo|curl)\b/);
    }
    // The two files that come from other jobs are checked and unpacked before the certificate is there.
    const names = stepsOf(jobs.sign).map(stepName);
    expect(names.slice(names.indexOf("Require the files the jobs above made and unpack the app"))).toEqual([
      "Require the files the jobs above made and unpack the app",
      "Write the certificate the app is encrypted for",
      "Import Apple Developer ID certificate",
      "Sign the app",
      "Verify that the signature fits the hand",
      "Pack and encrypt the app and report the digests",
      "Upload the encrypted app",
      "Cleanup Apple signing keychain",
    ]);
    expect(stepNamed(jobs.sign, "Cleanup Apple signing keychain")).toContain("if: ${{ always() }}");

    // The repository is public, and so is what its runs upload: the signed app leaves only encrypted.
    const profileSteps = stepsOf(jobs.profile).map(stepName);
    const checked = "Check the certificate the app will be encrypted for";
    expect(profileSteps.indexOf(checked)).toBe(profileSteps.indexOf("Find or make the profile and check that it fits") - 1);
    expect(stepNamed(jobs.profile, checked)).toContain("if: ${{ !inputs.profile_only }}");
    expect(stepNamed(jobs.sign, "Pack and encrypt the app and report the digests")).toContain('/usr/bin/openssl cms -encrypt -binary -aes256 -outform DER -in "$ARCHIVE" -out "$ARCHIVE.cms"');
    const uploads = stepsOf(jobs.sign).filter((step) => step.includes("actions/upload-artifact@"));
    expect(uploads.map((step) => /^ {10}path: (.+)$/m.exec(step)![1])).toEqual(["${{ runner.temp }}/ontology-atlas-hand-trial.zip.cms"]);
  });

  it("runs the scripts of the trial of the hand without an install, and the one with the key only reads and adds", () => {
    const root = join(WORKFLOW_DIR, "../..");
    const { source } = all.find(({ name }) => name === "hand-trial.yml")!;
    const started = ["profile", "sign"].flatMap((job) => [...jobBlock(source, job).matchAll(/node (scripts\/\S+\.mjs)/g)].map((match) => match[1]));
    expect(started).toEqual([
      "scripts/desktop-release/recipient-certificate.mjs",
      "scripts/desktop-release/make-hand-profile.mjs",
      "scripts/desktop-release/recipient-certificate.mjs",
      "scripts/desktop/sign-macos-app.mjs",
      "scripts/verify-macos/verify-hand-signing.mjs",
    ]);
    const read = new Set<string>();
    const packages: string[] = [];
    const follow = (file: string) => {
      if (read.has(file)) return;
      read.add(file);
      for (const [, name] of readFileSync(file, "utf8").matchAll(/(?:\bfrom|^import)\s*["']([^"'\n]+)["'];?$/gm)) {
        if (name.startsWith(".")) follow(join(file, "..", name));
        else if (!name.startsWith("node:")) packages.push(`${file}: ${name}`);
      }
    };
    for (const file of started) follow(join(root, file));
    expect(read.size, "no import was followed").toBeGreaterThan(started.length + 5);
    expect(packages).toEqual([]);

    const script = readFileSync(join(root, started[1]), "utf8");
    expect(script.match(/https?:\/\/[^"'`\s]+/g)).toEqual(["https://api.appstoreconnect.apple.com"]);
    expect(script).not.toMatch(/\b(?:DELETE|PATCH|PUT)\b|child_process|\bimport\s*\(/);
    expect(script.match(/\bfetch\(/g), "a request beside the one that is checked").toHaveLength(1);
    expect([...script.matchAll(/api\.add\("[^"]+", "([^"]+)"/g)].map((match) => match[1])).toEqual(["/v1/bundleIds", "/v1/profiles"]);
  });

  it("gives the Windows signing token to one step of a manual workflow that runs no repository code beside it", () => {
    // GitHub reads secret names without case.
    const readers = all.filter(({ source }) => /signpath_api_token/i.test(source));
    expect(readers.map(({ name }) => name)).toEqual(["windows-signing-check.yml"]);
    const { source } = readers[0];
    expect(source.match(/signpath_api_token/gi)).toHaveLength(1);
    expect(stepNamesUsingSecret(source, "SIGNPATH_API_TOKEN")).toEqual(["Submit the installer to SignPath"]);
    // Any other event runs on main too, so the environment's branch rule would admit it.
    const triggers = source.slice(source.indexOf("\non:\n"), source.indexOf("\npermissions:\n"));
    expect([...triggers.matchAll(/^ {2}(\S+):/gm)].map((match) => match[1])).toEqual(["workflow_dispatch"]);
    expect(source.match(/environment:/g)).toHaveLength(1);
    const sign = jobBlock(source, "sign");
    expect(sign).toMatch(/^    environment: release-signing$/m);
    expect(sign).toMatch(/^    runs-on: ubuntu-latest$/m);
    expect(sign).toMatch(/^          signing-policy-slug: test-signing$/m);
    expect(shellScripts(sign)).toEqual([]);
    expect([...sign.matchAll(/uses: (\S+)/g)].map((match) => match[1].split("@")[0])).toEqual([
      "SignPath/github-action-submit-signing-request",
      "actions/upload-artifact",
    ]);
    // The action hands this job's GITHUB_TOKEN to SignPath, so it may only read.
    expect(writePermissionsByJob(source)).toEqual({});
    expect(source).not.toMatch(/write-all/);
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
    // Main's code admits the tag's commit against main's head; the script writes release_sha and release_tree.
    expect(admission).toContain("MAIN_SHA: ${{ github.sha }}");
    expect(admission).toContain('--main-sha="$MAIN_SHA"');
    expect(admission).toContain("--github-output");
    expect(admission).toContain("release_sha: ${{ steps.admit.outputs.release_sha }}");
    expect(admission).toContain("release_tree: ${{ steps.admit.outputs.release_tree }}");
    expect(admission).toContain("release_tag=");
    expect(admission.indexOf("desktop:release-source")).toBeLessThan(admission.indexOf('git checkout --quiet --detach "$RELEASE_SHA"'));
    expect(admission).not.toMatch(/\$\{\{\s*secrets\./);

    expect(jobHeader(release, "sign-macos"), "sign-macos admission dependency").toMatch(/needs:\s*\[?admit-release\b/);
    expect(jobHeader(release, "sign-macos"), "sign-macos secret environment").toMatch(/environment:\s*release-signing/);
    for (const jobName of ["sign-macos", "stage-macos", "publish-macos"]) {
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
    for (const name of ["release-macos.yml", "build-release-files.yml", "build-release-files-macos.yml"]) {
      const release = all.find((w) => w.name === name)!.source.replace(/^\s*#.*$/gm, "");
      expect(release, name).not.toMatch(/uses:\s*(Swatinem\/rust-cache|actions\/cache|mozilla-actions\/sccache-action)@/);
      expect(release, name).not.toMatch(/^\s+cache(-dependency-path)?:\s*\S/m);
    }
  });

  it("never publishes a release or a promotion behind a newer stable release", () => {
    const sourceOf = (name: string) => all.find((w) => w.name === name)!.source;
    // One group for both: a cut waiting for approval and a promotion never publish side by side.
    for (const name of ["release-macos.yml", "promote-release.yml"]) {
      expect(sourceOf(name), `${name} concurrency`).toMatch(/^concurrency:\n  group: desktop-release\n  cancel-in-progress: false$/m);
    }
    // Right before each `--draft=false`, main's admission code rechecks the newest stable release.
    const publish = jobBlock(sourceOf("release-macos.yml"), "publish-macos");
    const recheck = publish.indexOf("check-macos-release-source.mjs --mode=publish");
    expect(recheck, "publish-macos rechecks the newest stable release").toBeGreaterThan(-1);
    expect(publish.lastIndexOf("node main-scripts/scripts/", recheck), "the recheck runs main's code").toBeGreaterThan(-1);
    expect(publish).toMatch(/path: main-scripts\n\s+sparse-checkout: scripts/);
    expect(publish.slice(publish.indexOf("path: main-scripts") - 200, publish.indexOf("path: main-scripts"))).toContain("ref: ${{ github.sha }}");
    for (const at of [...publish.matchAll(/--draft=false/g)].map((match) => match.index!)) {
      expect(recheck, "a draft is published before the recheck").toBeLessThan(at);
    }
  });

  it("reads every verdict and both audits before a key is used, in jobs without secrets or writes", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    for (const jobName of ["require-green-ci", "find-release-files", "audit-javascript"]) {
      const header = jobHeader(release, jobName);
      const block = jobBlock(release, jobName);
      expect(header, `${jobName} admission dependency`).toMatch(/needs:\s*admit-release/);
      expect(header, `${jobName} must stay outside the secret environment`).not.toMatch(/environment:/);
      expect(header.match(/^      [a-z-]+: write$/gm) ?? [], `${jobName} must not write`).toEqual([]);
      expect(expressions(block).filter((body) => SECRETS.test(body))).toEqual([]);
      // The jobs that judge GitHub's state run main's scripts, so a judge fixed after the tag applies;
      // the audit reads the release commit's own lock file.
      const judge = jobName !== "audit-javascript";
      expect(block, `${jobName} trusted checkout`).toContain(judge ? "ref: ${{ github.sha }}" : "ref: ${{ needs.admit-release.outputs.release_sha }}");
      expect(block).toMatch(/^\s+persist-credentials: false$/m);
    }
    const take = jobBlock(release, "take-release-files");
    expect(take, "take-release-files judges with main's scripts").toContain("ref: ${{ github.sha }}");
    expect(take, "the files are judged for the admitted version, not main's").toContain("RELEASE_VERSION: ${{ needs.admit-release.outputs.release_version }}");
    expect(jobBlock(release, "admit-release")).toContain("release_version: ${{ steps.tag.outputs.version }}");

    // GitHub runs a job only when all it needs passed, and a condition of a job's own would replace that.
    const conditional = [...release.slice(release.indexOf("\njobs:\n")).matchAll(/^ {4}if: .+$/gm)].map(([line]) => line);
    expect(conditional, "a job of the release states a condition of its own").toEqual([]);
    const needsOf = (jobName: string) => /^ {4}needs: \[(.+)\]$/m.exec(jobHeader(release, jobName))![1].split(", ");
    for (const jobName of ["sign-macos", "sign-linux"]) {
      expect(needsOf(jobName), jobName).toEqual([
        "admit-release", "require-green-ci", "check-release-credentials", "take-release-files", "audit-rust", "audit-javascript",
      ]);
    }
    expect(needsOf("stage-macos")).toEqual(["admit-release", "take-release-files", "sign-macos", "sign-linux"]);
    const gate = jobBlock(release, "require-green-ci");
    for (const judge of ["desktop/check-release-ci-runs.mjs", "desktop-release/check-release-full-checks.mjs", "desktop-release/check-release-browser-gate.mjs"]) {
      expect(gate, judge).toContain(`run: node scripts/${judge} --repo="$GITHUB_REPOSITORY" --sha="$RELEASE_SHA" --tree="$RELEASE_TREE" --tag="$RELEASE_TAG"\n`);
    }
    // Only a beta may be signed without the browser suite.
    expect([...gate.matchAll(/^ {8}if: (.+)$/gm)].map(([, condition]) => condition)).toEqual(["${{ needs.admit-release.outputs.release_channel == 'stable' }}"]);
  });

  it("the Intel macOS program in the .mcpb is the one sign-macos signed and notarized", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    const signing = jobBlock(release, "sign-macos");
    expect(signing).toContain("name: ontology-atlas-mcp-program-macos-x64\n");
    expect(signing).toContain("sign-macos-mcp-program.mjs");
    expect(signing).toContain("name: ontology-atlas-mcp-program-macos-x64-signed");
    // The staging job feeds the bundle from the signed artifact alone; the unsigned one is never read.
    const stage = jobBlock(release, "stage-macos");
    expect(stage).toContain("name: ontology-atlas-mcp-program-macos-x64-signed");
    expect(stage).not.toMatch(/name: ontology-atlas-mcp-program-macos-x64\n/);
  });

  it("keeps every signing secret out of the Windows job, which ships no in-app update", () => {
    const files = all.find((w) => w.name === "build-release-files.yml")!.source;
    const windows = jobBlock(files, "build-windows");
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
    const files = all.find((w) => w.name === "build-release-files-macos.yml")!.source;
    const build = jobBlock(files, "build-macos");
    const buildHeader = jobHeader(files, "build-macos");
    expect(build).toContain("- name: Build release app bundle\n        run: pnpm desktop:release-artifact -- --phase=build\n");
    expect(buildHeader, "the build must stay outside the secret environment").not.toMatch(/environment:/);
    expect(expressions(build).filter((body) => SECRETS.test(body))).toEqual([]);
    expect(build).not.toContain("security import");
    expect(build).toContain("sha256sums: ${{ steps.archive.outputs.sha256sums }}");

    const sign = jobBlock(release, "sign-macos");
    const at = (marker: string) => sign.indexOf(marker);
    expect(jobHeader(release, "sign-macos")).toMatch(/needs: \[admit-release, .*\btake-release-files\b.*\]/);
    for (const [job, block] of [["build-macos", build], ["sign-macos", sign]]) {
      expect(stepsOf(block).length, `${job} steps were not read`).toBeGreaterThan(8);
      expect(stepsOf(block).map(stepName), `${job} has a step no check can place by name`).not.toContain(UNNAMED);
    }
    for (const buildCode of ["--phase=build", "pnpm build", "tauri build", "cargo ", "mcp:build-binary", "setup-bun", "rust-toolchain"]) {
      expect(sign, `sign-macos runs build code beside the signing identity: ${buildCode}`).not.toContain(buildCode);
    }
    expect(sign).toContain("UNSIGNED_SHA256: ${{ needs.take-release-files.outputs.macos_sha256 }}");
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

  it("release token write permission exists only in the jobs that really write", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;

    // The workflow default is read-only. If one job's need to write grants
    // contents/checks write to the whole build, the checkout, install, and test actions
    // receive the same token.
    expect(release).toMatch(/^permissions:\n  contents: read\s*$/m);
    expect(jobBlock(release, "sign-macos")).not.toMatch(/^    permissions:/m);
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
    expect(jobHeader(release, "publish-macos")).toMatch(/needs: \[admit-release, take-release-files, stage-macos, attest-release\]/);

    // Pokes the helper itself so that a new job cannot slip past a check that only
    // knows the four existing names. The actual mapping assertions are just above.
    const synthetic = release.replace(
      "  sign-macos:\n",
      "  unexpected-writer:\n    permissions:\n      contents: write\n    steps:\n      - run: true\n\n  sign-macos:\n",
    );
    expect(writePermissionsByJob(synthetic)["unexpected-writer"]).toEqual(["contents"]);

    // The same poke in the reusable-workflow shape, which has no `steps:` to find.
    // Without this the helper could regress to steps-only and go green again, because
    // every job it then failed to read would simply be absent from the mapping.
    const syntheticCall = release.replace(
      "  sign-macos:\n",
      "  unexpected-caller:\n    permissions:\n      contents: write\n    uses: ./.github/workflows/publish-mcp-registry.yml\n    with:\n      tag: v0.0.0\n\n  sign-macos:\n",
    );
    expect(writePermissionsByJob(syntheticCall)["unexpected-caller"]).toEqual(["contents"]);
  });

  it("signing secrets are visible only in the release steps that need them", () => {
    const release = all.find((w) => w.name === "release-macos.yml")!.source;
    for (const jobName of ["admit-release", "check-release-credentials", "take-release-files", "sign-macos", "sign-linux", "stage-macos", "publish-macos"]) {
      expect(jobHeader(release, jobName), `${jobName} job env`).not.toMatch(
        /\$\{\{\s*secrets\.(?:APPLE_|TAURI_SIGNING_)/,
      );
    }

    const expectedSteps: Record<string, string[]> = {
      APPLE_CERTIFICATE_P12_BASE64: ["Check release credentials early", "Require signed release credentials", "Import Apple Developer ID certificate"],
      APPLE_CERTIFICATE_PASSWORD: ["Check release credentials early", "Require signed release credentials", "Import Apple Developer ID certificate"],
      APPLE_API_KEY_P8_BASE64: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact", "Sign and notarize the Intel macOS MCP program"],
      APPLE_API_KEY_ID: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact", "Sign and notarize the Intel macOS MCP program"],
      APPLE_API_ISSUER_ID: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact", "Sign and notarize the Intel macOS MCP program"],
      TAURI_SIGNING_PRIVATE_KEY: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact", "Sign the Linux packages"],
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: ["Check release credentials early", "Require signed release credentials", "Sign and notarize release artifact", "Sign the Linux packages"],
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

  it("grants actions: write only to the cache prune and lost-job rerun jobs, each running main's one script", () => {
    const grantsActionsWrite = all
      .filter(({ source }) => /^\s+actions: write\s*$/m.test(commentless(source)))
      .map(({ name }) => name);
    expect(grantsActionsWrite).toEqual(["cache-prune.yml", "rerun-lost-jobs.yml"]);
    const prune = all.find((w) => w.name === "cache-prune.yml")!.source;
    expect(cachePruneProblems(prune)).toEqual([]);
    const planted: [string, string][] = [
      ["a pull-request trigger", prune.replace("  workflow_dispatch:\n", "  workflow_dispatch:\n  pull_request:\n")],
      ["a workflow-wide permission", prune.replace("permissions: {}\n", "permissions:\n  contents: read\n")],
      ["a further write", prune.replace("      contents: read\n", "      contents: write\n")],
      ["a second command", prune.replace("--apply\n", "--apply\n      - run: pnpm install\n")],
      ["a branch other than main", prune.replace("    if: github.ref == 'refs/heads/main'\n", "")],
      ["a token left in git config", prune.replace("          persist-credentials: false\n", "")],
      ["a setup-node step", prune.replace("      - name: Delete", `      - uses: actions/setup-node@249970729cb0ef3589644e2896645e5dc5ba9c38 # v6\n        with:\n          node-version: 24\n      - name: Delete`)],
      ["a cache restore step", prune.replace("      - name: Delete", `      - uses: actions/cache/restore@${"0".repeat(40)}\n        with:\n          key: x\n          path: x\n      - name: Delete`)],
      ["a third-party action", prune.replace("uses: actions/checkout@", "uses: example-org/checkout@")],
      ["a dispatch input feeding the checkout", prune.replace("  workflow_dispatch:\n", "  workflow_dispatch:\n    inputs:\n      ref:\n        default: main\n").replace("          persist-credentials: false\n", "          persist-credentials: false\n          ref: ${{ inputs.ref }}\n")],
      ["a secret as the token", prune.replace("GH_TOKEN: ${{ github.token }}", "GH_TOKEN: ${{ secrets.X }}")],
      ["an issues trigger", prune.replace("  workflow_dispatch:\n", "  workflow_dispatch:\n  issues:\n    types: [opened]\n")],
      ["a release trigger", prune.replace("  workflow_dispatch:\n", "  workflow_dispatch:\n  release:\n    types: [published]\n")],
      ["a job-level NODE_OPTIONS", prune.replace("    steps:\n", "    env:\n      NODE_OPTIONS: --require ./x.js\n    steps:\n")],
      ["a container", prune.replace("    steps:\n", "    container: node:24\n    steps:\n")],
      ["no sparse checkout", prune.replace("          sparse-checkout: scripts/ci\n", "")],
      ["no concurrency", prune.replace(/^concurrency:\n(?: {2}.*\n)+/m, "")],
      ["a second job", `${prune}\n  other:\n    runs-on: ubuntu-latest\n    timeout-minutes: 1\n    steps:\n      - run: "true"\n`],
    ];
    expect(planted.filter(([, source]) => source === prune).map(([label]) => label), "a plant that changed nothing").toEqual([]);
    expect(planted.filter(([, source]) => cachePruneProblems(source).length === 0).map(([label]) => label)).toEqual([]);
  });

  it("reruns the lost jobs of every workflow that runs on macOS, where GitHub gives up on a waiting job", () => {
    const listed = /^ {4}workflows: \[(.+)\]$/m.exec(all.find((w) => w.name === "rerun-lost-jobs.yml")!.source)![1];
    const macos = all.filter(({ source }) => /^\s+(?:- )?(?:runs-on|runner): macos-/m.test(source)).map(({ source }) => /^name: (.+)$/m.exec(source)![1]);
    expect(macos.length, "no workflow with a macOS job was read").toBeGreaterThan(2);
    expect(macos.filter((name) => !listed.includes(`"${name}"`))).toEqual([]);
  });

  it("reruns lost jobs only from a finished run's event, holding no more than actions: write, and runs main's one script", () => {
    const rerun = all.find((w) => w.name === "rerun-lost-jobs.yml")!.source;
    expect(rerunLostJobsProblems(rerun)).toEqual([]);
    const planted: [string, string][] = [
      ["a pull-request trigger", rerun.replace("on:\n", "on:\n  pull_request:\n")],
      ["a workflow-wide permission", rerun.replace("permissions: {}\n", "permissions:\n  contents: read\n")],
      ["a further write", rerun.replace("      contents: read\n", "      contents: write\n")],
      ["a second command", rerun.replace("--run=\"$RUN_ID\"\n", "--run=\"$RUN_ID\"\n      - run: pnpm install\n")],
      ["the triggering run's code checked out", rerun.replace("          ref: main\n", "          ref: ${{ github.event.workflow_run.head_sha }}\n")],
      ["a token left in git config", rerun.replace("          persist-credentials: false\n", "")],
      ["a third-party action", rerun.replace("uses: actions/checkout@", "uses: example-org/checkout@")],
      ["a secret as the token", rerun.replace("GH_TOKEN: ${{ github.token }}", "GH_TOKEN: ${{ secrets.X }}")],
      ["no sparse checkout", rerun.replace("          sparse-checkout: scripts/ci\n", "")],
      ["a run that did not fail", rerun.replace("    if: github.event.workflow_run.conclusion == 'failure'\n", "")],
      ["a run title in the command", rerun.replace("RUN_ID: ${{ github.event.workflow_run.id }}", "RUN_ID: ${{ github.event.workflow_run.display_title }}")],
    ];
    expect(planted.filter(([, source]) => source === rerun).map(([label]) => label), "a plant that changed nothing").toEqual([]);
    expect(planted.filter(([, source]) => rerunLostJobsProblems(source).length === 0).map(([label]) => label)).toEqual([]);
  });
});

/** The second job holding `actions: write`: started only when a listed run finishes, it runs main's rerun script and nothing else. */
function rerunLostJobsProblems(source: string): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, problem: string) => {
    if (!ok) problems.push(problem);
  };
  const same = (actual: unknown, expected: unknown) => JSON.stringify(actual) === JSON.stringify(expected);
  const text = commentless(source);
  check(same(keysAt(text, 0), ["name", "on", "permissions", "concurrency", "jobs"]), `workflow keys are ${keysAt(text, 0).join(", ")}`);
  const triggerBlock = /^on:\n((?: {2,}.*\n|\s*\n)*)/m.exec(text)?.[1] ?? "";
  check(same([...triggerBlock.matchAll(/^ {2}([a-z_]+):/gm)].map((match) => match[1]), ["workflow_run"]), "starts on something other than a finished run");
  check(/^permissions: \{\}$/m.test(source), "the workflow-wide token is not empty");
  check(JSON.stringify(writePermissionsByJob(source)) === JSON.stringify({ rerun: ["actions"] }), "a job other than rerun writes, or rerun writes more than runs");
  const header = jobHeader(source, "rerun");
  check(/^    permissions:\n      actions: write\n      contents: read\n    timeout/m.test(header), "rerun holds more than actions: write and contents: read");
  // The script counts the attempts (`LAST_ATTEMPT`), so a lasting outage ends there.
  check(/^    if: github\.event\.workflow_run\.conclusion == 'failure'$/m.test(header), "rerun runs on something other than a failed run");
  const block = jobBlock(source, "rerun");
  check(/^\s+persist-credentials: false$/m.test(block), "the checkout keeps the token in git config");
  check(JSON.stringify(shellScripts(block)) === JSON.stringify(['node scripts/ci/rerun-lost-jobs.mjs --run="$RUN_ID"']), "rerun runs more than the one script");
  const steps = stepsOf(commentless(block));
  check(same(steps.map(stepKeys), [["uses", "with"], ["name", "run", "env"]]), "rerun runs other than a checkout then the one script");
  check(same([...text.matchAll(/uses: (\S+)/g)].map((match) => match[1]), ["actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803"]), "an action other than the pinned checkout");
  check(same([...(steps[0] ?? "").matchAll(/^ {10}(\S+):/gm)].map((match) => match[1]), ["ref", "sparse-checkout", "persist-credentials"]), "the checkout takes more than main, its sparse path and the credential switch");
  check(/^ {10}ref: main$/m.test(steps[0] ?? ""), "the checkout fetches the triggering run's code instead of main");
  check(/^ {10}sparse-checkout: scripts\/ci$/m.test(steps[0] ?? ""), "the checkout fetches more than scripts/ci");
  check(/\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n {10}RUN_ID: \$\{\{ github\.event\.workflow_run\.id \}\}\n*$/.test(steps[1] ?? ""), "the script's environment is more than the job token and the run id");
  return problems;
}

/** The one job holding `actions: write`: what may start it, what it may hold, and the one thing it runs. */
function cachePruneProblems(source: string): string[] {
  const problems: string[] = [];
  const check = (ok: boolean, problem: string) => {
    if (!ok) problems.push(problem);
  };
  const same = (actual: unknown, expected: unknown) => JSON.stringify(actual) === JSON.stringify(expected);
  const text = commentless(source);
  check(same(keysAt(text, 0), ["name", "on", "permissions", "concurrency", "jobs"]), `workflow keys are ${keysAt(text, 0).join(", ")}`);
  const triggerBlock = /^on:\n((?: {2,}.*\n|\s*\n)*)/m.exec(text)?.[1] ?? "";
  const triggers = [...triggerBlock.matchAll(/^ {2}([a-z_]+):/gm)].map((match) => match[1]);
  check(same(triggers, ["schedule", "workflow_dispatch"]), "starts on something other than a schedule or a dispatch");
  check(!/^\s+inputs:/m.test(triggerBlock), "a dispatch takes inputs");
  check(/^concurrency:\n  group: cache-prune\n  cancel-in-progress: false$/m.test(text), "two runs may overlap");
  const jobsBlock = text.slice(text.indexOf("\njobs:\n") + 1);
  check(same([...jobsBlock.matchAll(/^  ([A-Za-z0-9_-]+):\s*$/gm)].map((match) => match[1]), ["prune"]), "the workflow has a job besides prune");
  check(/^permissions: \{\}$/m.test(source), "the workflow-wide token is not empty");
  check(JSON.stringify(writePermissionsByJob(source)) === JSON.stringify({ prune: ["actions"] }), "a job other than prune writes, or prune writes more than caches");
  const header = jobHeader(source, "prune");
  check(/^    permissions:\n      actions: write\n      contents: read\n    timeout/m.test(header), "prune holds more than actions: write and contents: read");
  check(/^    if: github\.ref == 'refs\/heads\/main'$/m.test(header), "prune runs on a branch other than main");
  const block = jobBlock(source, "prune");
  check(/^\s+persist-credentials: false$/m.test(block), "the checkout keeps the token in git config");
  check(JSON.stringify(shellScripts(block)) === JSON.stringify(['node scripts/ci/prune-superseded-caches.mjs --repo="$GITHUB_REPOSITORY" --apply']), "prune runs more than the one script");
  check(same(keysAt(commentless(block), 4), ["name", "if", "runs-on", "permissions", "timeout-minutes", "steps"]), "prune gains a job key such as env or container");
  const steps = stepsOf(commentless(block));
  check(same(steps.map(stepKeys), [["uses", "with"], ["name", "run", "env"]]), "prune runs other than a checkout then the one script");
  check(same([...text.matchAll(/uses: (\S+)/g)].map((match) => match[1]), ["actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803"]), "an action other than the pinned checkout");
  check(same([...(steps[0] ?? "").matchAll(/^ {10}(\S+):/gm)].map((match) => match[1]), ["sparse-checkout", "persist-credentials"]), "the checkout takes more than its sparse path and the credential switch");
  check(/^ {10}sparse-checkout: scripts\/ci$/m.test(steps[0] ?? ""), "the checkout fetches more than scripts/ci");
  check(/\n {8}env:\n {10}GH_TOKEN: \$\{\{ github\.token \}\}\n*$/.test(steps[1] ?? ""), "the script's environment is more than the job token");
  return problems;
}

/**
 * The Linux release follows the macOS split: `build-linux` runs the third-party build code with no
 * secret, on the oldest system the release names, from AppImage tools pinned by SHA-256;
 * `smoke-linux` installs and launches each format; `sign-linux` alone holds the updater key, runs no
 * repository code and builds nothing. Each rule is a function of the workflow text, so the planted
 * cases below prove each one can fail.
 */
const SHA256 = /^[0-9a-f]{64}$/;
const commentless = (source: string) => source.replace(/^\s*#.*$/gm, "");
const stepNamed = (block: string, name: string) => stepsOf(block).find((step) => stepName(step) === name) ?? "";
const stepKeys = (step: string) => [...step.matchAll(/^ {6}- ([a-z-]+):|^ {8}([a-z-]+):/gm)].map((match) => match[1] ?? match[2]);
const usesOf = (block: string) => [...block.matchAll(/^ {8}uses: ([^@\s]+)@/gm)].map((match) => match[1]);
const secretsIn = (block: string) => expressions(block).filter((body) => SECRETS.test(body));
const inOrder = (block: string, names: string[]) =>
  names.every((name, i) => i === 0 || stepsOf(block).findIndex((s) => stepName(s) === names[i - 1]) < stepsOf(block).findIndex((s) => stepName(s) === name));

/**
 * Tauri's bundler looks for these names in its tool cache; the runtime goes to the appimage plugin. Another
 * CLI may look elsewhere: read `prepare_tools` in its `linuxdeploy.rs`, then name the version here.
 */
const APPIMAGE_TOOLS_READ_BY_CLI = "2.13.1";
const APPIMAGE_TOOL_FILES = [
  "$tools/AppRun-x86_64",
  "$tools/linuxdeploy-07333c6-x86_64/linuxdeploy-07333c6-x86_64.AppImage",
  "$tools/linuxdeploy-plugin-appimage-x86_64/linuxdeploy-plugin-appimage.AppImage",
  "${APPIMAGE_TOOLS}/runtime-x86_64",
];

/**
 * Every step of the three Linux jobs of both release workflows, in order, with its exact keys: a gate that gains `if:` or
 * `continue-on-error:`, or a step added between two gates, changes this shape.
 */
const LINUX_JOB_STEPS: Record<string, [string, string[]][]> = {
  "build-linux": [
    ["Install the build system packages", ["name", "run"]],
    ["Checkout", ["name", "uses", "with"]],
    ["Let Git read the checkout as the container's root", ["name", "run"]],
    ["Setup Node.js", ["name", "uses", "with"]],
    ["Empty the tests nothing ships from", ["name", "run"]],
    ["Enable Corepack pnpm", ["name", "run"]],
    ["Setup Rust", ["name", "uses", "with"]],
    ["Install dependencies", ["name", "run"]],
    ["Verify the version files agree", ["name", "run"]],
    ["Name the source tree the app embeds", ["name", "id", "shell", "run"]],
    ["Download the static x86_64 MCP program", ["name", "uses", "with"]],
    ["Embed the static MCP program as the sidecar", ["name", "id", "env", "run"]],
    ["Seed the AppImage tools pinned by SHA-256", ["name", "run"]],
    ["Build the Linux packages", ["name", "run", "env"]],
    ["Repack the AppImage to use the host's libwayland", ["name", "env", "run"]],
    ["Stage the Linux packages under their public names", ["name", "id", "run"]],
    ["Refuse a program that needs a glibc newer than 2.35", ["name", "run"]],
    ["Upload the unsigned Linux packages", ["name", "uses", "with"]],
  ],
  "smoke-linux": [
    ["Install the display and session packages", ["name", "run"]],
    ["Checkout", ["name", "uses", "with"]],
    ["Setup Node.js", ["name", "uses", "with"]],
    ["Download the unsigned Linux packages", ["name", "uses", "with"]],
    ["Require the packages build-linux built", ["name", "env", "run"]],
    ["Install the package", ["name", "run"]],
    ["Launch the installed app and require the map to render", ["name", "run"]],
    ["Require the AppImage to name a graphics library the computer lacks", ["name", "run"]],
    ["Check the installed MCP program", ["name", "env", "run"]],
  ],
  "sign-linux": [
    ["Download the smoked Linux packages", ["name", "uses", "with"]],
    ["Require the packages build-linux built and smoke-linux ran", ["name", "env", "run"]],
    ["Fetch the Tauri signer pinned by SHA-256", ["name", "env", "run"]],
    ["Sign the Linux packages", ["name", "env", "run"]],
    ["Write the checksums beside the packages", ["name", "run"]],
    ["Upload workflow artifact", ["name", "uses", "with"]],
  ],
};

/** The Linux steps of the staging job, which must run on every release like the jobs above. */
const LINUX_STAGE_STEPS = [
  "Download the Linux packages",
  "Require the three smoked Linux packages with their checksums and signatures",
  "Verify the Linux updater signatures against the app's public key",
  "Require the Linux packages to carry the bundle's linux-x64 MCP program",
];

const PIPED_TO_SHELL = /\b(?:curl|wget)\b[^\n]*\|\s*(?:sudo\s+)?(?:ba|da|z)?sh\b/;
const DIGEST_CHECK_OF_BUILD = `printf '%s\\n' "$LINUX_SHA256SUMS" | sha256sum --check --strict`;

/** A gate that can be skipped, swallowed or bypassed: what text checks of one step cannot see. */
function gateShapeProblems(steps: string[], expected: [string, string[]][], where: string): string[] {
  const problems: string[] = [];
  const actual = steps.map((step) => [stepName(step), stepKeys(step)]);
  if (JSON.stringify(actual) !== JSON.stringify(expected)) {
    problems.push(`${where} steps or their keys changed: ${actual.map(([name, keys]) => `${name} [${(keys as string[]).join(", ")}]`).join("; ")}`);
  }
  for (const step of steps) {
    const keys = stepKeys(step);
    if (keys.includes("if") || keys.includes("continue-on-error")) problems.push(`${where}: "${stepName(step)}" may be skipped or ignored`);
    const code = commentless(step);
    if (PIPED_TO_SHELL.test(code)) problems.push(`${where}: "${stepName(step)}" pipes a download to a shell`);
    for (const line of code.split("\n").filter((text) => text.includes("sha256sum --check"))) {
      if (/\|\||\|\s*true\b|;\s*true\b/.test(line)) problems.push(`${where}: "${stepName(step)}" swallows a digest check: ${line.trim()}`);
    }
  }
  return problems;
}

/** `contents: read` or nothing: the Linux jobs read the repository and write only artifacts. */
function linuxPermissionsProblem(header: string, job: string, expected: string): string | null {
  const block = /^    permissions:(.*)\n((?: {6}.*\n)*)/m.exec(header);
  const written = block ? `${block[1].trim()}|${block[2].trim()}` : "absent";
  return written === expected ? null : `${job} permissions are ${written}, not ${expected}`;
}

function linuxBuildProblems(release: string): string[] {
  const problems: string[] = [];
  const header = jobHeader(release, "build-linux");
  const block = jobBlock(release, "build-linux");
  const check = (holds: boolean, problem: string) => holds || problems.push(problem);
  check(/^    needs: build-mcp-programs$/m.test(header), "build-linux needs changed");
  check(/^    container:\n      image: ubuntu:22\.04@sha256:[0-9a-f]{64}$/m.test(header), "build-linux is not in ubuntu:22.04 pinned by digest");
  check(JSON.stringify(keysAt(block, 4)) === JSON.stringify(["name", "needs", "runs-on", "container", "defaults", "permissions", "timeout-minutes", "outputs", "env", "steps"]), `build-linux job keys are ${keysAt(block, 4).join(", ")}`);
  check(/^    defaults: \{ run: \{ shell: bash \} \}$/m.test(header), "build-linux steps run under the container's sh, dash on Ubuntu, not bash");
  const permissions = linuxPermissionsProblem(header, "build-linux", "|contents: read");
  check(permissions === null, permissions ?? "");
  problems.push(...gateShapeProblems(stepsOf(block), LINUX_JOB_STEPS["build-linux"], "build-linux"));
  check(stepNamed(block, "Let Git read the checkout as the container's root").includes('git config --global --add safe.directory "$GITHUB_WORKSPACE"\n'), "Git may refuse the checkout as dubious ownership");
  check(secretsIn(block).length === 0 && !block.includes("TAURI_SIGNING"), "build-linux reads a secret or names the updater key");
  check(JSON.stringify(usesOf(block)) === JSON.stringify(["actions/checkout", "actions/setup-node", "dtolnay/rust-toolchain", "actions/download-artifact", "actions/upload-artifact"]), `build-linux uses ${usesOf(block).join(", ")}`);
  check(stepNamed(block, "Build the Linux packages").includes("        run: pnpm tauri build --bundles appimage,deb,rpm -- --locked\n"), "the Linux build command changed");
  check(!/createUpdaterArtifacts|--config/.test(stepNamed(block, "Build the Linux packages")), "the Linux build overrides the config");
  check(inOrder(block, ["Embed the static MCP program as the sidecar", "Seed the AppImage tools pinned by SHA-256", "Build the Linux packages", "Repack the AppImage to use the host's libwayland", "Stage the Linux packages under their public names", "Refuse a program that needs a glibc newer than 2.35", "Upload the unsigned Linux packages"]), "build-linux steps are out of order or missing");

  const sidecar = stepNamed(block, "Embed the static MCP program as the sidecar");
  check(block.includes("name: release-files-mcp-linux-x64\n"), "build-linux does not read the static MCP program artifact");
  check(sidecar.includes("install -D -m 0755 .tmp/mcp-program/ontology-atlas-mcp-x86_64-unknown-linux-musl src-tauri/binaries/ontology-atlas-mcp-x86_64-unknown-linux-gnu"), "the sidecar is not the static program");
  check(sidecar.includes("BUILT_PROGRAM: ${{ needs.build-mcp-programs.outputs.linux-x64 }}") && sidecar.includes('echo "$BUILT_PROGRAM" | sha256sum --check --strict'), "the sidecar is not checked against the program build-mcp-programs reported");
  check(!commentless(block).includes("mcp:build-binary"), "build-linux builds its own MCP program");

  const toolsRoot = /^      APPIMAGE_TOOLS: (\S+)$/m.exec(header)?.[1];
  const build = stepNamed(block, "Build the Linux packages");
  check(toolsRoot !== undefined && build.includes(`          XDG_CACHE_HOME: ${toolsRoot}\n`), "the build does not read the seeded tool cache");
  check(toolsRoot !== undefined && build.includes(`          LDAI_RUNTIME_FILE: ${toolsRoot}/runtime-x86_64\n`), "the AppImage runtime is not the pinned one");
  const seed = commentless(stepNamed(block, "Seed the AppImage tools pinned by SHA-256"));
  check(seed.includes('tools="${APPIMAGE_TOOLS}/tauri"'), "the tools are not seeded where the bundler looks");
  check(/fetch\(\) \{[^}]*\n\s+echo "\$3 {2}\$2" \| sha256sum --check --strict\n[^}]*\}/.test(seed), "a seeded tool is not checked against its pin");
  for (const file of APPIMAGE_TOOL_FILES) {
    const pin = new RegExp(`^\\s+"${escapePattern(file)}" (\\S+)$`, "m").exec(seed)?.[1];
    check(pin !== undefined && SHA256.test(pin), `${file} is not seeded with a SHA-256 pin`);
  }
  check(!/\/(?:master|main|continuous)\//.test(seed), "a tool comes from a moving address");

  const repack = commentless(stepNamed(block, "Repack the AppImage to use the host's libwayland"));
  check(seed.includes('> "${APPIMAGE_TOOLS}/seeded"') && repack.includes('diff "${APPIMAGE_TOOLS}/seeded" - <<<"$seen" || {'), "a tool the bundler downloaded itself goes unnoticed");
  check(repack.includes("host_libraries=(libwayland-client.so.0 libwayland-cursor.so.0 libwayland-egl.so.1)") && repack.includes('rm -f "${appdirs[0]}/usr/lib/$library"'), "the repack does not remove the bundled libwayland client libraries");
  check(repack.includes('install -m 0755 scripts/release/appimage/name-missing-libraries.sh "${appdirs[0]}/apprun-hooks/"') && repack.includes(`[[ "$(grep -c '^source .*name-missing-libraries\\.sh"$' "$apprun")" == 1 ]]`), "the AppImage ends without a word when the computer lacks a library");
  check(repack.includes('"${APPIMAGE_TOOLS}/tauri/linuxdeploy-plugin-appimage-x86_64/linuxdeploy-plugin-appimage.AppImage" --appdir'), "the repack does not use the pinned AppImage plugin");
  check(repack.includes('LDAI_RUNTIME_FILE="${APPIMAGE_TOOLS}/runtime-x86_64"'), "the repack does not use the pinned runtime");
  check(repack.includes('[[ ! -e "$listing/squashfs-root/usr/lib/$library" ]]'), "the repacked AppImage is not checked for libwayland");
  check(repack.includes('install -m 0755 "$mcp_program" "${appdirs[0]}/usr/bin/ontology-atlas-mcp"'), "the repack keeps the MCP program linuxdeploy changed");
  check(repack.includes('cmp "$mcp_program" "$listing/squashfs-root/usr/bin/ontology-atlas-mcp"'), "the repacked AppImage's MCP program is not compared with the built one");
  check(repack.includes('          epoch="$(git show -s --format=%ct "$SOURCE_SHA")"\n          [[ "$epoch" =~ ^[0-9]+$ ]] ||') && repack.includes('SOURCE_DATE_EPOCH="$epoch"'), "the repack's commit time can fail silently");

  const floor = stepNamed(block, "Refuse a program that needs a glibc newer than 2.35");
  check(floor.includes("node scripts/verify-linux/check-glibc-floor.mjs --max=2.35 "), "the glibc floor is not 2.35");
  for (const unpack of ["dpkg-deb -x linux-upload/*.deb", "bsdtar -xf linux-upload/*.rpm", "--appimage-extract"]) {
    check(floor.includes(unpack), `the glibc check does not unpack ${unpack}`);
  }
  return problems;
}

const SMOKE_CELLS = [
  "deb ubuntu:22.04",
  "deb debian:12",
  "rpm fedora",
  "AppImage ubuntu:22.04",
  "AppImage ubuntu:24.04",
  "AppImage debian:12",
  "AppImage fedora",
];

function linuxSmokeProblems(release: string): string[] {
  const problems: string[] = [];
  const header = jobHeader(release, "smoke-linux");
  const block = jobBlock(release, "smoke-linux");
  const check = (holds: boolean, problem: string) => holds || problems.push(problem);
  check(/^    needs: build-linux$/m.test(header), "smoke-linux needs changed");
  check(JSON.stringify(keysAt(block, 4)) === JSON.stringify(["name", "needs", "runs-on", "container", "defaults", "strategy", "permissions", "timeout-minutes", "env", "steps"]), `smoke-linux job keys are ${keysAt(block, 4).join(", ")}`);
  check(/^    defaults: \{ run: \{ shell: bash \} \}$/m.test(header), "smoke-linux steps run under the container's sh, dash on Ubuntu, not bash");
  const permissions = linuxPermissionsProblem(header, "smoke-linux", "|contents: read");
  check(permissions === null, permissions ?? "");
  problems.push(...gateShapeProblems(stepsOf(block), LINUX_JOB_STEPS["smoke-linux"], "smoke-linux"));
  check(secretsIn(block).length === 0, "smoke-linux reads a secret");
  check(/^      fail-fast: false$/m.test(header), "one failed cell cancels the others");
  const cells = [...header.matchAll(/^ {10}- format: (\S+)\n {12}system: .+\n {12}image: (\S+)$/gm)].map((match) => ({ format: match[1], image: match[2] }));
  check(cells.every(({ image }) => /^[a-z]+:[\w.]+@sha256:[0-9a-f]{64}$/.test(image)), "a smoke image is not pinned by digest");
  const named = cells.map(({ format, image }) => `${format} ${image.startsWith("fedora:") ? "fedora" : image.split("@")[0]}`);
  check(JSON.stringify(named) === JSON.stringify(SMOKE_CELLS), `smoke cells are ${named.join(", ")}`);
  check(!/\bsleep\b|Start-Sleep|waitForTimeout/.test(commentless(block)), "smoke-linux waits a fixed time");
  check(inOrder(block, ["Download the unsigned Linux packages", "Require the packages build-linux built", "Install the package", "Launch the installed app and require the map to render", "Check the installed MCP program"]), "smoke-linux steps are out of order or missing");

  const digests = stepNamed(block, "Require the packages build-linux built");
  check(digests.includes("LINUX_SHA256SUMS: ${{ needs.build-linux.outputs.sha256sums }}") && digests.includes(DIGEST_CHECK_OF_BUILD), "smoke-linux does not check the packages build-linux built");
  const launch = stepNamed(block, "Launch the installed app and require the map to render");
  check(launch.includes("node scripts/verify-linux/verify-linux-app-launch.mjs"), "smoke-linux does not run the Linux launch driver");
  const required = /grep -qx '(.+?)' <<<"\$report"/.exec(launch)?.[1].replace(/\\(.)/g, "$1");
  check(required === linuxSuccessLine("/en/topology/") && launch.includes("--route=/en/topology/"), "smoke-linux does not require the driver's success line");
  const mcp = stepNamed(block, "Check the installed MCP program");
  check(mcp.includes("MCP_PROGRAM_SHA256: ${{ needs.build-linux.outputs.mcp_program_sha256 }}") && mcp.includes("sha256sum --check --strict"), "the installed MCP program is not compared with the bundle's");
  check(mcp.includes("node scripts/packaging/verify-mcp-binary.mjs"), "the installed MCP program is not started");
  const lacking = stepNamed(block, "Require the AppImage to name a graphics library the computer lacks");
  check(lacking.includes("for library in libEGL.so.1 libGLESv2.so.2; do") && lacking.includes('[[ "$code" == 127 ]]') && lacking.includes('grep -qx "$library" <<<"$said"'), "the smoke does not require the AppImage to name a missing library");
  return problems;
}

function linuxSignProblems(release: string): string[] {
  const problems: string[] = [];
  const header = jobHeader(release, "sign-linux");
  const block = jobBlock(release, "sign-linux");
  const code = commentless(block);
  const check = (holds: boolean, problem: string) => holds || problems.push(problem);
  check(/^    needs: \[admit-release, require-green-ci, check-release-credentials, take-release-files, audit-rust, audit-javascript\]$/m.test(header), "sign-linux does not wait for the gates, the audits and the verified files");
  check(/^    environment: release-signing$/m.test(header) && /^    runs-on: ubuntu-latest$/m.test(header), "sign-linux runs outside release-signing or on another runner");
  check(JSON.stringify(keysAt(block, 4)) === JSON.stringify(["name", "needs", "environment", "runs-on", "permissions", "timeout-minutes", "steps"]), `sign-linux job keys are ${keysAt(block, 4).join(", ")}`);
  const permissions = linuxPermissionsProblem(header, "sign-linux", "{}|");
  check(permissions === null, permissions ?? "");
  problems.push(...gateShapeProblems(stepsOf(block), LINUX_JOB_STEPS["sign-linux"], "sign-linux"));
  check(secretsIn(header).length === 0, "sign-linux puts a secret in its job header");
  const steps = stepsOf(block);
  check(JSON.stringify(usesOf(block)) === JSON.stringify(["actions/download-artifact", "actions/upload-artifact"]), `sign-linux uses ${usesOf(block).join(", ")}`);
  for (const marker of ["pnpm", "npm ", "install", "cargo ", "tauri build", "--bundles", "node ", "apt-get", "dnf ", "actions/checkout", "setup-node", "rust-toolchain", "scripts/"]) {
    check(!code.includes(marker), `sign-linux runs ${marker}`);
  }
  check(JSON.stringify(steps.filter((step) => secretsIn(step).length > 0).map(stepName)) === JSON.stringify(["Sign the Linux packages"]), "a sign-linux step other than the signing one reads a secret");
  check(block.includes("name: ontology-atlas-unsigned-linux-x64\n") && block.includes("name: ontology-atlas-linux-x64\n"), "sign-linux does not hand the smoked artifact to staging");
  const digests = stepNamed(block, "Require the packages build-linux built and smoke-linux ran");
  check(digests.includes("LINUX_SHA256SUMS: ${{ needs.take-release-files.outputs.linux_sha256sums }}") && digests.includes(DIGEST_CHECK_OF_BUILD), "sign-linux signs bytes it did not check against build-linux");
  const signer = stepNamed(block, "Fetch the Tauri signer pinned by SHA-256");
  const signerPin = /^ {10}TAURI_CLI_SHA256: (\S+)$/m.exec(signer)?.[1];
  check(signerPin !== undefined && SHA256.test(signerPin) && signer.includes('echo "${TAURI_CLI_SHA256}  $RUNNER_TEMP/tauri-cli.tgz" | sha256sum --check --strict'), "the signer is not pinned by SHA-256");
  check(stepNamed(block, "Sign the Linux packages").includes('"$RUNNER_TEMP/tauri-cli/cargo-tauri" signer sign "$package"'), "the packages are not signed with the fetched signer");
  return problems;
}

function linuxStagingProblems(release: string): string[] {
  const problems: string[] = [];
  const stage = jobBlock(release, "stage-macos");
  const needed = /^    needs: \[(.+)\]$/m.exec(jobHeader(release, "stage-macos"))?.[1].split(", ") ?? [];
  const check = (holds: boolean, problem: string) => holds || problems.push(problem);
  check(!/^    if:/m.test(jobHeader(release, "stage-macos")), "staging states a condition, which may run it after a failure");
  for (const job of ["take-release-files", "sign-linux"]) {
    check(needed.includes(job), `staging does not require ${job}`);
  }
  const packages = stepNamed(stage, "Require the three smoked Linux packages with their checksums and signatures");
  check(packages.includes("LINUX_SHA256SUMS: ${{ needs.take-release-files.outputs.linux_sha256sums }}") && packages.includes(DIGEST_CHECK_OF_BUILD), "staging does not check the Linux packages against build-linux");
  const stageSteps = stepsOf(stage).filter((step) => LINUX_STAGE_STEPS.includes(stepName(step)));
  problems.push(...gateShapeProblems(stageSteps, [
    [LINUX_STAGE_STEPS[0], ["name", "uses", "with"]],
    [LINUX_STAGE_STEPS[1], ["name", "env", "run"]],
    [LINUX_STAGE_STEPS[2], ["name", "run"]],
    [LINUX_STAGE_STEPS[3], ["name", "run"]],
  ], "stage-macos"));
  const signatures = stepNamed(stage, LINUX_STAGE_STEPS[2]);
  check(signatures.includes("run: node scripts/release/verify-updater-signature.mjs --config=src-tauri/tauri.conf.json release-assets/linux/*.deb release-assets/linux/*.rpm release-assets/linux/*.AppImage\n"), "staging does not verify the Linux signatures against the app's public key");
  check(secretsIn(signatures).length === 0, "the signature check reads a secret");
  check(inOrder(stage, [LINUX_STAGE_STEPS[1], LINUX_STAGE_STEPS[2], "Hand the installers and bundle to provenance attestation", "Upload draft GitHub Release assets"]), "the Linux signatures are verified after attestation or upload");
  check(packages.includes('[[ -s "${packages[0]}.sig" ]]'), "staging does not require each updater signature");
  const bundled = stepNamed(stage, "Require the Linux packages to carry the bundle's linux-x64 MCP program");
  check(
    bundled.includes('carried="$(dpkg-deb --fsys-tarfile release-assets/linux/*.deb | tar -xO --wildcards \'*usr/bin/ontology-atlas-mcp\' | sha256sum | cut -d \' \' -f 1)"') &&
      bundled.includes("release-assets/mcp/*.mcpb server/ontology-atlas-mcp-x86_64-unknown-linux-musl | sha256sum") &&
      bundled.includes('[[ "$bundled" == "$carried" ]]'),
    "staging does not compare the program the .deb carries with the bundle's",
  );
  return problems;
}

/** One replacement that must find its text, so a probe that changed nothing cannot pass. */
function plant(source: string, from: string | RegExp, to: string): string {
  const changed = source.replace(from, to);
  if (changed === source) throw new Error(`planted text not found: ${from}`);
  return changed;
}

describe("Linux release jobs", () => {
  const release = workflows().find((w) => w.name === "release-macos.yml")!.source;
  const files = workflows().find((w) => w.name === "build-release-files.yml")!.source;

  it("builds the Linux packages on the glibc 2.35 floor with no key, from pinned AppImage tools", () => {
    expect(linuxBuildProblems(files)).toEqual([]);
    const read = (file: string) => JSON.parse(readFileSync(join(WORKFLOW_DIR, "../../src-tauri", file), "utf8"));
    expect(read("tauri.conf.json").bundle.createUpdaterArtifacts, "the base config makes updater artifacts").toBe(false);
    expect(JSON.stringify(read("tauri.linux.conf.json")), "the Linux config overrides the updater artifacts").not.toContain("createUpdaterArtifacts");
  });

  it("seeds the tools where the installed Tauri CLI looks for them", () => {
    expect(/'@tauri-apps\/cli@([^']+)'/.exec(readFileSync("pnpm-lock.yaml", "utf8"))?.[1]).toBe(APPIMAGE_TOOLS_READ_BY_CLI);
  });

  it("installs and launches each format on its pinned systems and checks the MCP program it carries", () => {
    expect(linuxSmokeProblems(files)).toEqual([]);
  });

  it("signs only the smoked packages, in a job that holds the key and runs no build or install", () => {
    expect(linuxSignProblems(release)).toEqual([]);
    for (const job of ["build-linux", "smoke-linux"]) {
      expect(stepNamesUsingSecret(jobBlock(files, job), "TAURI_SIGNING_PRIVATE_KEY"), job).toEqual([]);
    }
    expect(stepNamesUsingSecret(jobBlock(release, "sign-linux"), "TAURI_SIGNING_PRIVATE_KEY")).toEqual(["Sign the Linux packages"]);
  });

  it("stages the Linux packages only after they were taken and signed, with the bytes they built and signed", () => {
    expect(linuxStagingProblems(release)).toEqual([]);
  });

  const planted: [string, (source: string) => string[], (source: string) => string][] = [
    ["the build floor is not pinned", linuxBuildProblems, (s) => plant(s, /(build-linux:[\s\S]*?image: ubuntu:22\.04)@sha256:[0-9a-f]{64}/, "$1")],
    ["the build runs its steps under sh", linuxBuildProblems, (s) => plant(s, /(build-linux:[\s\S]*?)    defaults: \{ run: \{ shell: bash \} \}\n/, "$1")],
    ["the smoke runs its steps under sh", linuxSmokeProblems, (s) => plant(s, /(smoke-linux:[\s\S]*?)    defaults: \{ run: \{ shell: bash \} \}\n/, "$1")],
    ["the build moves to Ubuntu 24.04", linuxBuildProblems, (s) => plant(s, /(build-linux:[\s\S]*?image: )ubuntu:22\.04/, "$1ubuntu:24.04")],
    ["the build receives the updater key", linuxBuildProblems, (s) => plant(s, "          XDG_CACHE_HOME: /opt/appimage-tools\n", "          XDG_CACHE_HOME: /opt/appimage-tools\n          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}\n")],
    ["the build turns updater artifacts on", linuxBuildProblems, (s) => plant(s, "run: pnpm tauri build --bundles appimage,deb,rpm -- --locked\n", "run: pnpm tauri build --bundles appimage,deb,rpm --config '{\"bundle\":{\"createUpdaterArtifacts\":true}}' -- --locked\n")],
    ["a seeded tool goes unchecked", linuxBuildProblems, (s) => plant(s, 'echo "$3  $2" | sha256sum --check --strict', "true")],
    ["a tool loses its pin", linuxBuildProblems, (s) => plant(s, /("\$tools\/linuxdeploy-07333c6-x86_64\/linuxdeploy-07333c6-x86_64\.AppImage") [0-9a-f]{64}/, "$1")],
    ["a tool comes from master", linuxBuildProblems, (s) => plant(s, "linuxdeploy-plugin-appimage/releases/download/1-alpha-20250213-1/", "linuxdeploy-plugin-appimage/releases/download/continuous/")],
    ["the bundler reads another tool cache", linuxBuildProblems, (s) => plant(s, "          XDG_CACHE_HOME: /opt/appimage-tools\n", "          XDG_CACHE_HOME: /tmp/elsewhere\n")],
    ["the AppImage runtime is fetched at bundle time", linuxBuildProblems, (s) => plant(s, "          LDAI_RUNTIME_FILE: /opt/appimage-tools/runtime-x86_64\n", "")],
    ["the glibc floor rises", linuxBuildProblems, (s) => plant(s, "check-glibc-floor.mjs --max=2.35", "check-glibc-floor.mjs --max=2.39")],
    ["the AppImage is not unpacked for the glibc check", linuxBuildProblems, (s) => plant(s, /--appimage-extract >\/dev\/null\)\n {10}node scripts\/verify-linux/, ">/dev/null)\n          node scripts/verify-linux")],
    ["the sidecar is built in place of the static program", linuxBuildProblems, (s) => plant(s, "install -D -m 0755 .tmp/mcp-program/ontology-atlas-mcp-x86_64-unknown-linux-musl src-tauri/binaries/ontology-atlas-mcp-x86_64-unknown-linux-gnu", "pnpm mcp:build-binary")],
    ["the AppImage keeps the changed MCP program", linuxBuildProblems, (s) => plant(s, 'install -m 0755 "$mcp_program" "${appdirs[0]}/usr/bin/ontology-atlas-mcp"', "true")],
    ["the AppImage's MCP program is not compared", linuxBuildProblems, (s) => plant(s, 'cmp "$mcp_program" ', "true ")],
    ["the AppImage keeps its bundled libwayland", linuxBuildProblems, (s) => plant(s, 'rm -f "${appdirs[0]}/usr/lib/$library"', "true")],
    ["the bundler's own downloads go unnoticed", linuxBuildProblems, (s) => plant(s, 'diff "${APPIMAGE_TOOLS}/seeded" - <<<"$seen" ||', "true ||")],
    ["the repack drops the pinned runtime", linuxBuildProblems, (s) => plant(s, 'LDAI_RUNTIME_FILE="${APPIMAGE_TOOLS}/runtime-x86_64" \\\n', "\\\n")],
    ["the repack step is removed", linuxBuildProblems, (s) => plant(s, /      # linuxdeploy copies some of the build system's libwayland[\s\S]*?(      - name: Stage the Linux packages)/, "$1")],
    ["the AppImage loses its library check", linuxBuildProblems, (s) => plant(s, 'install -m 0755 scripts/release/appimage/name-missing-libraries.sh "${appdirs[0]}/apprun-hooks/"', "true")],
    ["the smoke takes any end of the app for the message", linuxSmokeProblems, (s) => plant(s, '[[ "$code" == 127 ]]', '[[ "$code" != 0 ]]')],
    ["the AppImage Fedora cell is dropped", linuxSmokeProblems, (s) => plant(s, /          - format: AppImage\n            system: Fedora 45\n.*\n/, "")],
    ["a seeded tool check is swallowed with || true", linuxBuildProblems, (s) => plant(s, 'echo "$3  $2" | sha256sum --check --strict', 'echo "$3  $2" | sha256sum --check --strict || true')],
    ["the smoke launch step is skipped by an if", linuxSmokeProblems, (s) => plant(s, "      - name: Launch the installed app and require the map to render\n        run: |", "      - name: Launch the installed app and require the map to render\n        if: ${{ false }}\n        run: |")],
    ["the smoke launch step continues on error", linuxSmokeProblems, (s) => plant(s, "      - name: Launch the installed app and require the map to render\n        run: |", "      - name: Launch the installed app and require the map to render\n        continue-on-error: true\n        run: |")],
    ["staging drops the build-linux digest check", linuxStagingProblems, (s) => plant(s, "          printf '%s\\n' \"$LINUX_SHA256SUMS\" | sha256sum --check --strict\n          for kind", "          for kind")],
    ["the sign step pipes a fetched script to bash", linuxSignProblems, (s) => plant(s, '          for package in linux-upload/*; do\n', '          curl -fsSL https://example.invalid/x.sh | bash\n          for package in linux-upload/*; do\n')],
    ["the glibc step is skipped by an if", linuxBuildProblems, (s) => plant(s, "      - name: Refuse a program that needs a glibc newer than 2.35\n        run: |", "      - name: Refuse a program that needs a glibc newer than 2.35\n        if: ${{ false }}\n        run: |")],
    ["the repack step is skipped by an if", linuxBuildProblems, (s) => plant(s, "      - name: Repack the AppImage to use the host's libwayland\n        env:", "      - name: Repack the AppImage to use the host's libwayland\n        if: ${{ false }}\n        env:")],
    ["the build fetches an unpinned tool in a new step", linuxBuildProblems, (s) => plant(s, "      - name: Build the Linux packages\n", "      - name: Extra\n        run: curl -fsSL https://example.invalid/t -o /opt/appimage-tools/tauri/x\n\n      - name: Build the Linux packages\n")],
    ["the build drops the Git ownership fix", linuxBuildProblems, (s) => plant(s, /      # The container runs as root in a workspace[\s\S]*?(      - name: Setup Node\.js\n        uses: actions\/setup-node@\S+ # v\d+\n        with:\n          node-version: 24\n\n      # So a release may take)/, "$1")],
    ["the repack's commit time is read inline again", linuxBuildProblems, (s) => plant(s, 'SOURCE_DATE_EPOCH="$epoch"', 'SOURCE_DATE_EPOCH="$(git show -s --format=%ct "$SOURCE_SHA")"')],
    ["the build may write to the repository", linuxBuildProblems, (s) => plant(s, /(build-linux:\n(?:    .*\n|      .*\n)*?    permissions:\n      contents: )read/, "$1write")],
    ["signing gains repository read access", linuxSignProblems, (s) => plant(s, "    permissions: {}\n", "    permissions:\n      contents: read\n")],
    ["staging stops verifying the Linux signatures", linuxStagingProblems, (s) => plant(s, /      # Every installed app's updater checks the \.sig[\s\S]*?(      - name: Build the MCP ecosystem bundle)/, "$1")],
    ["the signature check is given the private key", linuxStagingProblems, (s) => plant(s, "      - name: Verify the Linux updater signatures against the app's public key\n", "      - name: Verify the Linux updater signatures against the app's public key\n        env:\n          TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}\n")],
    ["the Fedora rpm cell is dropped", linuxSmokeProblems, (s) => plant(s, /          - format: rpm\n.*\n.*\n/, "")],
    ["a smoke image is not pinned", linuxSmokeProblems, (s) => plant(s, /(- format: AppImage\n\s+system: Debian 12\n\s+image: debian:12)@sha256:[0-9a-f]{64}/, "$1")],
    ["the smoke sleeps", linuxSmokeProblems, (s) => plant(s, '          report="$(node scripts/verify-linux', '          sleep 30\n          report="$(node scripts/verify-linux')],
    ["the smoke drops the success line", linuxSmokeProblems, (s) => plant(s, /grep -qx '\\\[verify-linux\\\] \/en\/topology\/ rendered in the installed app' <<<"\$report" \|\| \{[^}]*\}/, "true")],
    ["the smoke skips the digest check", linuxSmokeProblems, (s) => plant(s, /(smoke-linux:[\s\S]*?)\(cd linux-upload && printf '%s\\n' "\$LINUX_SHA256SUMS" \| sha256sum --check --strict\)/, "$1true")],
    ["the MCP program is not compared", linuxSmokeProblems, (s) => plant(s, '          echo "${MCP_PROGRAM_SHA256}  ${program}" | sha256sum --check --strict\n', "")],
    ["signing runs pnpm install", linuxSignProblems, (s) => plant(s, "      - name: Fetch the Tauri signer pinned by SHA-256\n", "      - name: Prepare\n        run: pnpm install --frozen-lockfile\n\n      - name: Fetch the Tauri signer pinned by SHA-256\n")],
    ["signing builds with cargo", linuxSignProblems, (s) => plant(s, '          for package in linux-upload/*; do\n', '          cargo build --release\n          for package in linux-upload/*; do\n')],
    ["signing runs tauri build", linuxSignProblems, (s) => plant(s, '          for package in linux-upload/*; do\n', '          npx tauri build --bundles deb\n          for package in linux-upload/*; do\n')],
    ["signing checks out repository code", linuxSignProblems, (s) => plant(s, "      - name: Download the smoked Linux packages\n", "      - name: Checkout\n        uses: actions/checkout@d23441a48e516b6c34aea4fa41551a30e30af803 # v6\n\n      - name: Download the smoked Linux packages\n")],
    ["signing no longer waits for the verified files", linuxSignProblems, (s) => plant(s, /(sign-linux:\n(?:    .*\n)*?    needs: \[.*), take-release-files, /, "$1, ")],
    ["signing no longer waits for the checks", linuxSignProblems, (s) => plant(s, /(sign-linux:\n(?:    .*\n)*?    needs: \[admit-release), require-green-ci, /, "$1, ")],
    ["the sidecar is not checked against its digest", linuxBuildProblems, (s) => plant(s, 'echo "$BUILT_PROGRAM" | sha256sum --check --strict', "true")],
    ["signing leaves release-signing", linuxSignProblems, (s) => plant(s, /(sign-linux:\n(?:    .*\n)*?)    environment: release-signing\n/, "$1")],
    ["the key moves to the job", linuxSignProblems, (s) => plant(s, /(sign-linux:\n(?:    .*\n)*?    runs-on: ubuntu-latest\n)/, "$1    env:\n      TAURI_SIGNING_PRIVATE_KEY: ${{ secrets.TAURI_SIGNING_PRIVATE_KEY }}\n")],
    ["signing skips the digest check", linuxSignProblems, (s) => plant(s, /(sign-linux:[\s\S]*?)\(cd linux-upload && printf '%s\\n' "\$LINUX_SHA256SUMS" \| sha256sum --check --strict\)/, "$1true")],
    ["the signer is not pinned", linuxSignProblems, (s) => plant(s, 'echo "${TAURI_CLI_SHA256}  $RUNNER_TEMP/tauri-cli.tgz" | sha256sum --check --strict', "true")],
    ["staging compares the bundle with itself", linuxStagingProblems, (s) => plant(s, "dpkg-deb --fsys-tarfile release-assets/linux/*.deb | tar -xO --wildcards '*usr/bin/ontology-atlas-mcp'", "unzip -p release-assets/mcp/*.mcpb server/ontology-atlas-mcp-x86_64-unknown-linux-musl")],
    ["staging stops requiring sign-linux", linuxStagingProblems, (s) => plant(s, "needs: [admit-release, take-release-files, sign-macos, sign-linux]", "needs: [admit-release, take-release-files, sign-macos]")],
    ["staging runs whatever became of what it needs", linuxStagingProblems, (s) => plant(s, "    name: Stage Draft Desktop Release\n", "    name: Stage Draft Desktop Release\n    if: ${{ always() }}\n")],
    ["staging stops requiring signatures", linuxStagingProblems, (s) => plant(s, /\s+\[\[ -s "\$\{packages\[0\]\}\.sig" \]\] \|\| \{[^}]*\}/, "")],
  ];
  it.each(planted)("probe: turns red when %s", (_label, problems, mutate) => {
    const source = problems === linuxBuildProblems || problems === linuxSmokeProblems ? files : release;
    expect(problems(mutate(source))).not.toEqual([]);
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
   * The context `main` requires, as its job's `name:` line.
   */
  const REQUIRED_CONTEXT_JOB_NAMES = ["Required checks"];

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

  it("goes green only when the plan and every planned machine succeeded, never over a skipped one", () => {
    const checks = all.find((w) => w.name === "checks.yml")!.source;
    const { required } = (parse(checks) as { jobs: Record<string, { name: string; needs: string[]; steps: { env: Record<string, string>; run: string }[] }> }).jobs;
    expect(required.name).toBe("Required checks");
    expect(required.needs).toEqual(["plan", "checks"]);
    const [step] = required.steps;
    expect(step.env).toEqual({
      PLAN: "${{ needs.plan.result }}",
      MACHINES: "${{ needs.plan.outputs.machines }}",
      CHECKS: "${{ needs.checks.result }}",
    });
    const verdict = (PLAN: string, MACHINES: string, CHECKS: string) =>
      spawnSync("bash", ["-e", "-c", step.run], { env: { PATH: process.env.PATH, PLAN, MACHINES, CHECKS }, encoding: "utf8" }).status === 0;
    const one = '[{"part":"1/1","rust":false}]';
    expect(verdict("success", one, "success")).toBe(true);
    expect(verdict("success", "[]", "skipped"), "a reused verdict plans no machine").toBe(true);
    for (const [plan, machines, result] of [
      ["success", one, "failure"], ["success", one, "cancelled"], ["success", one, "skipped"], ["success", one, ""],
      ["success", "", "skipped"], ["success", "[]", "failure"],
      ["failure", "", "skipped"], ["failure", "[]", "skipped"], ["failure", one, "success"], ["cancelled", "", "skipped"], ["skipped", "", "skipped"], ["", "", ""],
    ]) expect(verdict(plan, machines, result), `${plan} | ${machines} | ${result}`).toBe(false);
  });

  /**
   * A run of `main` skips every lane when an earlier run passed every job on its tree, so the lookup
   * must be unable to write anything and must never decide a pull request's or a nightly run.
   */
  it("reuses a passing run's verdict only on main's own run, through a read-only token", () => {
    const checks = all.find((w) => w.name === "checks.yml")!.source;
    expect(checks).toMatch(/^permissions:\n  contents: read\n/m);
    const permissions = /^    permissions:\n((?:      .*\n?)*)/m.exec(jobHeader(checks, "plan"))?.[1] ?? "";
    expect(permissions.trim().split("\n").map((line) => line.trim()).sort()).toEqual(["actions: read", "contents: read"]);
    expect(checks.match(/^    permissions:/gm), "a job other than the plan widens the token").toHaveLength(1);
    const plan = jobBlock(checks, "plan");
    const find = plan.slice(plan.indexOf("      - name: Find a passing run of this tree\n"), plan.indexOf("      - name: Build impact plan\n"));
    expect(find).toContain("        if: github.event_name == 'repository_dispatch'\n");
    expect(find).toContain("node scripts/desktop/find-passing-run-of-tree.mjs");
    expect(find, "a pull request leaves its far tests to main, so its pass would let them run nowhere").toContain("--exclude-event=pull_request\n");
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
    expect(onPullRequest.length).toBeGreaterThan(2);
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
        // A job no pull request starts needs no word on drafts.
        const guarded = header.includes(DRAFT_GUARD) || /^    if: (?:\$\{\{ !failure\(\) && !cancelled\(\) && )?github\.event_name != 'pull_request' && [^|]+$/m.test(header);
        expect(guarded, `${workflow.name}: job ${job} runs on a draft`).toBe(true);
      }
    }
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
