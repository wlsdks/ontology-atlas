import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./check-macos-release-secrets.mjs", import.meta.url));
const STRUCTURALLY_VALID_PKCS12 = Buffer.from([
  0x30, 0x1e, 0x02, 0x01, 0x03, 0x30, 0x19, 0x06,
  0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01,
  0x07, 0x01, 0xa0, 0x0c, 0x04, 0x0a, 0x30, 0x08,
  0x02, 0x01, 0x00, 0x04, 0x03, 0x70, 0x31, 0x32,
]).toString("base64");
const STRUCTURALLY_VALID_P8 = Buffer.from(
  "-----BEGIN PRIVATE KEY-----\nprivate-key-material\n-----END PRIVATE KEY-----\n",
).toString("base64");

const VALID = {
  APPLE_CERTIFICATE_P12_BASE64: STRUCTURALLY_VALID_PKCS12,
  APPLE_CERTIFICATE_PASSWORD: "certificate-password",
  APPLE_API_KEY_P8_BASE64: STRUCTURALLY_VALID_P8,
  APPLE_API_KEY_ID: "KEYID12345",
  APPLE_API_ISSUER_ID: "11111111-2222-3333-4444-555555555555",
  TAURI_SIGNING_PRIVATE_KEY: "private-key",
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "private-key-password",
};
const NAMES = Object.keys(VALID);

/** The gate with exactly these secrets set; whatever the machine itself holds is left out. */
function run(secrets, args = []) {
  const env = { ...process.env };
  for (const name of NAMES) delete env[name];
  return spawnSync(process.execPath, [SCRIPT, ...args], { encoding: "utf8", env: { ...env, ...secrets } });
}

/** The secrets a printed list names, each with what it is for. */
const listed = (output) => [...output.matchAll(/^ +(?:- )?([A-Z0-9_]+) — \S/gm)].map((match) => match[1]);

test("accepts exactly the seven signing and notarization secrets", () => {
  const result = run(VALID);

  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /signing, notarization, and updater secrets are present and structurally valid/);
});

test("names every missing secret, and the old Apple ID credentials stand in for none", () => {
  const legacy = { APPLE_ID: "developer@example.com", APPLE_APP_SPECIFIC_PASSWORD: "app-specific-password", APPLE_TEAM_ID: "ABCDE12345" };
  const { TAURI_SIGNING_PRIVATE_KEY_PASSWORD: _missing, ...oneShort } = VALID;
  for (const [secrets, missing] of [[legacy, NAMES], [oneShort, ["TAURI_SIGNING_PRIVATE_KEY_PASSWORD"]]]) {
    const result = run(secrets);

    assert.equal(result.status, 1);
    assert.deepEqual(listed(result.stderr), missing);
    assert.match(result.stderr, /not Mac App Store submission/);
    assert.match(result.stderr, /refusing to publish an unsigned or unnotarized/);
  }
});

test("refuses a certificate or notarization key that is not what its name says", () => {
  const base64 = (text) => Buffer.from(text).toString("base64");
  for (const [name, value, reason] of [
    // Node's decoder skips the stray characters, so only the check on them sees this one.
    ["APPLE_CERTIFICATE_P12_BASE64", `!!!!${STRUCTURALLY_VALID_PKCS12}`, /must be a base64-encoded \.p12 export[\s\S]*cannot import its signing certificate/],
    ["APPLE_CERTIFICATE_P12_BASE64", base64("not-a-pkcs12-certificate-but-long-enough"), /must decode to a PKCS#12 DER sequence with a valid length envelope[\s\S]*cannot import its signing certificate/],
    ["APPLE_API_KEY_P8_BASE64", base64("not-a-private-key"), /must decode to an App Store Connect \.p8 private key/],
  ]) {
    const result = run({ ...VALID, [name]: value });

    assert.equal(result.status, 1, String(reason));
    assert.match(result.stderr, reason);
  }
});

test("help lists each of the seven secrets with what it is for", () => {
  const result = run({}, ["--help"]);

  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(listed(result.stdout), NAMES);
  assert.match(result.stdout, /not Mac App Store submission credentials/);
});
