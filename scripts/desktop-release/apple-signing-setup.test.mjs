import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_DIR,
  ENVIRONMENT_SECRETS,
  LOCAL_ONLY_VALUES,
  OBSOLETE_REPOSITORY_SECRETS,
  OPTIONAL_SECRETS,
  OWNER_ENTERED_SECRETS,
  REPOSITORY_SECRETS,
  REQUIRED_SECRETS,
  missingSecrets,
  parseArgs,
  repositoryScopedSecrets,
  setupSecretCommand,
} from "./apple-signing-setup.mjs";

test("the seven required secrets and the optional one are what the hosted workflow reads", () => {
  const workflow = readFileSync(".github/workflows/release-macos.yml", "utf8");
  const workflowNames = [...workflow.matchAll(/secrets\.([A-Z0-9_]+)/g)].map((match) => match[1]);
  const uniqueNames = [...new Set(workflowNames)];

  assert.equal(REQUIRED_SECRETS.length, 7, "exactly five Apple and two updater secrets are required");
  assert.deepEqual([...REQUIRED_SECRETS, ...OPTIONAL_SECRETS].sort(), uniqueNames.sort());
});

test("owner-entered secrets are the credential ones", () => {
  // The local helper produces only the certificate bundle; Apple/Tauri credentials go into the protected env by hand.
  for (const name of OWNER_ENTERED_SECRETS) {
    assert.ok(REQUIRED_SECRETS.includes(name), `${name} is not in the required set`);
  }
  assert.deepEqual(OWNER_ENTERED_SECRETS, [
    "APPLE_API_KEY_P8_BASE64",
    "APPLE_API_KEY_ID",
    "APPLE_API_ISSUER_ID",
    "TAURI_SIGNING_PRIVATE_KEY",
    "TAURI_SIGNING_PRIVATE_KEY_PASSWORD",
  ]);
});

test("setup commands keep API credentials in release-signing and retained identities at repository scope", () => {
  const commands = REQUIRED_SECRETS.map((name) => setupSecretCommand(name, "me/fork"));

  assert.equal(commands.length, 7);
  for (const command of ENVIRONMENT_SECRETS.map((name) => setupSecretCommand(name, "me/fork"))) {
    assert.match(command, /gh secret set [A-Z0-9_]+ --env release-signing --repo me\/fork/);
  }
  for (const command of REPOSITORY_SECRETS.map((name) => setupSecretCommand(name, "me/fork"))) {
    assert.match(command, /gh secret set [A-Z0-9_]+ --repo me\/fork/);
    assert.doesNotMatch(command, /--env/);
  }
  for (const command of commands) {
    for (const localOnly of LOCAL_ONLY_VALUES) {
      assert.doesNotMatch(command, new RegExp(localOnly));
    }
  }
});

test("every command prints the GitHub setup without changing anything there", () => {
  const root = mkdtempSync(join(tmpdir(), "apple-signing-setup-"));
  const log = join(root, "gh-calls.jsonl");
  const fake = (name, body) => writeFileSync(join(root, name), `#!${process.execPath}
const fs = require("node:fs");
const args = process.argv.slice(2);
${body}
`, { mode: 0o755 });
  fake("gh", `fs.appendFileSync(${JSON.stringify(log)}, JSON.stringify(args) + "\\n");`);
  // openssl asks a person for a passphrase; here it only leaves the files it was asked for.
  fake("openssl", `for (const flag of ["-out", "-keyout"]) if (args.includes(flag)) fs.writeFileSync(args[args.indexOf(flag) + 1], "made");`);
  writeFileSync(join(root, "developer-id.cer"), "certificate");
  const helper = fileURLToPath(new URL("./apple-signing-setup.mjs", import.meta.url));
  // The helper starts on macOS only, and CI runs this on Linux.
  const onMac = "data:text/javascript,Object.defineProperty(process,'platform',{value:'darwin'})";
  const run = (...args) => spawnSync(process.execPath, ["--import", onMac, helper, ...args, `--dir=${join(root, "keys")}`, "--repo=me/fork"], {
    encoding: "utf8",
    env: { ...process.env, PATH: root },
  });
  try {
    const csr = run("csr", "--name=Hong Gildong", "--email=me@example.com");
    assert.equal(csr.status, 0, csr.stderr);
    const bundle = run("bundle", `--cer=${join(root, "developer-id.cer")}`);
    assert.equal(bundle.status, 0, bundle.stderr);
    const verify = run("verify");
    assert.equal(verify.status, 1, "a repository with no secret is not ready");
    for (const name of REQUIRED_SECRETS) {
      assert.match(bundle.stdout, new RegExp(`gh secret set ${name} `));
      assert.match(verify.stderr, new RegExp(`gh secret set ${name} `));
    }
    const calls = readFileSync(log, "utf8").trim().split("\n").map(JSON.parse);
    assert.deepEqual(calls.map((args) => args.slice(0, 2)), [["secret", "list"], ["secret", "list"]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("private key default location is in the home directory and outside this checkout", () => {
  // A private key inside a working tree can be committed.
  const inside = (parent) => {
    const path = relative(parent, DEFAULT_DIR);
    return !isAbsolute(path) && !path.startsWith("..");
  };
  assert.ok(inside(homedir()), DEFAULT_DIR);
  assert.ok(!inside(fileURLToPath(new URL("../..", import.meta.url))), DEFAULT_DIR);
});

test("args parse command, paths, and repo override", () => {
  assert.deepEqual(parseArgs(["csr", '--name=Hong Gildong', "--email=me@example.com"]), {
    command: "csr",
    dir: DEFAULT_DIR,
    cer: undefined,
    name: "Hong Gildong",
    email: "me@example.com",
    repo: "wlsdks/ontology-atlas",
  });

  const bundle = parseArgs(["bundle", "--cer=/tmp/x.cer", "--dir=/tmp/keys", "--repo=me/fork"]);
  assert.equal(bundle.command, "bundle");
  assert.equal(bundle.cer, "/tmp/x.cer");
  assert.equal(bundle.dir, "/tmp/keys");
  assert.equal(bundle.repo, "me/fork");
});

test("no command falls back to help rather than acting", () => {
  assert.equal(parseArgs([]).command, "help");
  assert.equal(parseArgs(["--dir=/tmp"]).command, "help");
});

test("verify reports exactly what is still missing", () => {
  const header = "NAME                          UPDATED\n";
  assert.deepEqual(missingSecrets(header + REQUIRED_SECRETS.join("  2026-07-27\n")), []);

  assert.deepEqual(
    missingSecrets(`${header}APPLE_CERTIFICATE_P12_BASE64  2026-07-27\nAPPLE_CERTIFICATE_PASSWORD  2026-07-27\n`),
    ENVIRONMENT_SECRETS,
  );

  assert.deepEqual(missingSecrets(""), ENVIRONMENT_SECRETS);
  assert.deepEqual(missingSecrets("", REPOSITORY_SECRETS), REPOSITORY_SECRETS);
});

test("repository copies are reported without treating them as environment secrets", () => {
  const header = "NAME                          UPDATED\n";
  assert.deepEqual(
    repositoryScopedSecrets(
      `${header}APPLE_API_KEY_ID  2026-07-27\nAPPLE_ID  2026-07-27\nTAURI_SIGNING_PRIVATE_KEY  2026-07-27\nUNRELATED  2026-07-27\n`,
    ),
    ["APPLE_API_KEY_ID", "APPLE_ID"],
  );
  assert.ok(OBSOLETE_REPOSITORY_SECRETS.includes("APPLE_ID"));
});
