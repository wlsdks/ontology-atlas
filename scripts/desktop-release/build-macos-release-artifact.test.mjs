import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  main,
  releaseArtifactSteps,
  runReleaseArtifactPipeline,
  withNotaryApiKeyFile,
} from "./build-macos-release-artifact.mjs";

const ALL_SECRETS = {
  APPLE_CERTIFICATE_P12_BASE64: "certificate-bytes",
  APPLE_CERTIFICATE_PASSWORD: "certificate-password",
  APPLE_API_KEY_P8_BASE64: "notary-private-key-bytes",
  APPLE_API_KEY_ID: "KEYID12345",
  APPLE_API_ISSUER_ID: "issuer-id",
  TAURI_SIGNING_PRIVATE_KEY: "updater-private-key",
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "updater-password",
};

test("the release pipeline exposes each credential only to the step that needs it", () => {
  const calls = [];
  const result = runReleaseArtifactPipeline({
    cwd: process.cwd(),
    env: {
      PATH: "/usr/bin:/bin",
      CI: "true",
      NOTARYTOOL_KEY_PATH: "/private/tmp/notary/AuthKey.p8",
      ...ALL_SECRETS,
    },
    spawn(command, args, options) {
      calls.push({ command, args, env: options.env });
      return { status: 0 };
    },
  });

  assert.equal(result, 0);
  assert.equal(calls.length, 11, "every release step must be classified instead of silently skipped");

  const byScript = new Map(calls.map((call) => [call.args[0], call]));
  const secretCheck = byScript.get("desktop:release-secrets");
  for (const [name, value] of Object.entries(ALL_SECRETS)) {
    assert.equal(secretCheck.env[name], value, `${name} must reach only the credential validator first`);
  }

  for (const script of ["build", "desktop:smoke", "desktop:build:app:prebuilt", "desktop:sign", "desktop:sign:dmg", "desktop:verify-release-dmg", "desktop:verify-install"]) {
    const call = byScript.get(script);
    assert.equal(call.env.NOTARYTOOL_KEY_PATH, undefined, `${script} inherited the notary key path`);
    for (const name of Object.keys(ALL_SECRETS)) {
      assert.equal(call.env[name], undefined, `${script} inherited ${name}`);
    }
  }

  const repack = byScript.get("desktop:repack-updater");
  assert.equal(repack.env.TAURI_SIGNING_PRIVATE_KEY, ALL_SECRETS.TAURI_SIGNING_PRIVATE_KEY);
  assert.equal(repack.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD, ALL_SECRETS.TAURI_SIGNING_PRIVATE_KEY_PASSWORD);
  for (const name of Object.keys(ALL_SECRETS).filter((key) => !key.startsWith("TAURI_"))) {
    assert.equal(repack.env[name], undefined, `desktop:repack-updater inherited ${name}`);
  }

  const notarize = byScript.get("desktop:notarize");
  assert.equal(notarize.env.NOTARYTOOL_KEY_PATH, "/private/tmp/notary/AuthKey.p8");
  assert.equal(notarize.env.APPLE_API_KEY_ID, ALL_SECRETS.APPLE_API_KEY_ID);
  assert.equal(notarize.env.APPLE_API_ISSUER_ID, ALL_SECRETS.APPLE_API_ISSUER_ID);
  assert.equal(notarize.env.APPLE_API_KEY_P8_BASE64, undefined);
  assert.equal(notarize.env.APPLE_CERTIFICATE_PASSWORD, undefined);
  assert.equal(notarize.env.TAURI_SIGNING_PRIVATE_KEY, undefined);
});

test("the build phase runs before any signing material and receives no credential", () => {
  const phases = {};
  for (const phase of ["build", "sign"]) {
    const calls = [];
    runReleaseArtifactPipeline({
      env: { PATH: "/usr/bin:/bin", NOTARYTOOL_KEY_PATH: "/private/tmp/notary/AuthKey.p8", ...ALL_SECRETS },
      phase,
      spawn(command, args, options) {
        calls.push({ script: args[0], env: options.env });
        return { status: 0 };
      },
    });
    phases[phase] = calls;
  }

  assert.deepEqual(phases.build.map((call) => call.script), ["build", "desktop:smoke", "desktop:build:app:prebuilt"]);
  for (const call of phases.build) {
    for (const name of [...Object.keys(ALL_SECRETS), "NOTARYTOOL_KEY_PATH"]) {
      assert.equal(call.env[name], undefined, `${call.script} inherited ${name}`);
    }
  }
  assert.deepEqual(phases.sign.map((call) => call.script), [
    "desktop:sign",
    "desktop:repack-updater",
    "scripts/desktop/package-macos-dmg.mjs",
    "desktop:sign:dmg",
    "desktop:notarize",
    "desktop:verify-release-dmg",
    "desktop:verify-install",
  ]);
  assert.equal(releaseArtifactSteps().length, phases.build.length + phases.sign.length + 1);
});

test("the one static build gets a heap that four locales fit in on a 7 GB runner", () => {
  const calls = [];
  runReleaseArtifactPipeline({
    env: { PATH: "/usr/bin:/bin" },
    phase: "build",
    spawn(command, args, options) {
      calls.push({ script: args[0], env: options.env });
      return { status: 0 };
    },
  });
  assert.equal(calls.find((call) => call.script === "build").env.NODE_OPTIONS, "--max-old-space-size=4096");
  assert.equal(calls.find((call) => call.script === "desktop:smoke").env.NODE_OPTIONS, undefined);
});

test("the app bundle step packages the app folder the smoke checked instead of building a second one", () => {
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  const conf = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8"));
  const scripts = releaseArtifactSteps("build").map((step) => step.args[0]);
  assert.equal(scripts.filter((script) => script === "build").length, 1);
  assert.ok(scripts.indexOf("build") < scripts.indexOf("desktop:smoke"));
  assert.ok(scripts.indexOf("desktop:smoke") < scripts.indexOf("desktop:build:app:prebuilt"));

  const check = "node scripts/desktop/check-app-folder.mjs";
  assert.equal(conf.build.beforeBuildCommand, "pnpm build:app", "a bare tauri build still builds its own app folder");
  // The prebuilt step skips the second build but still checks the folder it embeds holds only what the app uses.
  const override = ` --config '${JSON.stringify({ build: { beforeBuildCommand: check } })}'`;
  // Cargo's `--locked` goes last, after `--`, where Tauri hands the rest to Cargo.
  const locked = " -- --locked";
  assert.ok(pkg.scripts["desktop:build:app"].endsWith(locked), "the app build resolves anew instead of using Cargo.lock");
  assert.equal(pkg.scripts["desktop:build:app:prebuilt"], `${pkg.scripts["desktop:build:app"].slice(0, -locked.length)}${override}${locked}`);

  const rehearsed = pkg.scripts["desktop:release-artifact:unsigned"].split(" && ");
  assert.deepEqual(rehearsed.slice(0, 3), ["pnpm build", "pnpm desktop:smoke", "pnpm desktop:build:app:prebuilt"]);
});

test("an unknown phase runs nothing", () => {
  assert.throws(() => releaseArtifactSteps("notarize"), /unknown --phase=notarize/);
  assert.equal(main(["--phase=notarize"], {}), 1);
});

test("the Tauri build makes no updater archive, so the build needs no updater key", () => {
  const conf = JSON.parse(fs.readFileSync("src-tauri/tauri.conf.json", "utf8"));
  assert.equal(conf.bundle.createUpdaterArtifacts, false);
  assert.ok(conf.plugins.updater.pubkey, "the installed app still verifies updates against this key");
});

test("the public release-artifact command uses the credential-isolating orchestrator", () => {
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
  assert.equal(
    pkg.scripts["desktop:release-artifact"],
    "node scripts/desktop-release/build-macos-release-artifact.mjs",
  );
});

test("the notarization private key exists as a 0600 temp file only while the pipeline uses it", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-notary-test-"));
  const privateKey = "-----BEGIN PRIVATE KEY-----\nprivate-key-material\n-----END PRIVATE KEY-----\n";
  let observedPath = "";

  try {
    const value = withNotaryApiKeyFile(
      {
        ...ALL_SECRETS,
        APPLE_API_KEY_P8_BASE64: Buffer.from(privateKey).toString("base64"),
      },
      (env) => {
        observedPath = env.NOTARYTOOL_KEY_PATH;
        assert.equal(fs.readFileSync(observedPath, "utf8"), privateKey);
        assert.equal(fs.statSync(observedPath).mode & 0o777, 0o600);
        return "pipeline-result";
      },
      { tempRoot },
    );

    assert.equal(value, "pipeline-result");
    assert.ok(observedPath);
    assert.equal(fs.existsSync(observedPath), false, "private key temp file survived the pipeline");
    assert.deepEqual(fs.readdirSync(tempRoot), []);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test("the notarization private key temp file is removed when the pipeline throws", () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "atlas-notary-failure-test-"));
  const privateKey = "-----BEGIN PRIVATE KEY-----\nprivate-key-material\n-----END PRIVATE KEY-----\n";
  let observedPath = "";

  try {
    assert.throws(
      () =>
        withNotaryApiKeyFile(
          { APPLE_API_KEY_P8_BASE64: Buffer.from(privateKey).toString("base64") },
          (env) => {
            observedPath = env.NOTARYTOOL_KEY_PATH;
            throw new Error("simulated pipeline failure");
          },
          { tempRoot },
        ),
      /simulated pipeline failure/,
    );
    assert.equal(fs.existsSync(observedPath), false);
    assert.deepEqual(fs.readdirSync(tempRoot), []);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
