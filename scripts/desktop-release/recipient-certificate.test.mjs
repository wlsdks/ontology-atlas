import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";

import { recipientCertificate } from "./recipient-certificate.mjs";

const folder = mkdtempSync(path.join(os.tmpdir(), "atlas-recipient-"));
after(() => rmSync(folder, { recursive: true, force: true }));

function pair(name, ...key) {
  const [keyFile, file] = [`${name}.key`, `${name}.pem`].map((one) => path.join(folder, one));
  const made = spawnSync("openssl", ["req", "-x509", "-nodes", "-sha256", "-days", "7", "-subj", "/CN=trial", ...key, "-keyout", keyFile, "-out", file], { encoding: "utf8" });
  assert.equal(made.status, 0, made.stderr);
  return { certificate: readFileSync(file, "utf8"), key: readFileSync(keyFile, "utf8") };
}
const base64 = (text) => Buffer.from(text).toString("base64");
const { certificate, key } = pair("good", "-newkey", "rsa:2048");

test("one valid certificate is taken as it is", () => {
  assert.equal(recipientCertificate(base64(certificate)), certificate);
});

test("what nobody could open, or holds more than one certificate, is refused", () => {
  for (const [given, says] of [
    [undefined, /needs recipient_certificate/],
    ["", /needs recipient_certificate/],
    [certificate, /is not base64/],
    [base64("a text"), /exactly one/],
    [base64(certificate + certificate), /exactly one/],
    [base64("-----BEGIN CERTIFICATE-----\nAAAA\n-----END CERTIFICATE-----\n"), /can be read/],
    [base64(pair("small", "-newkey", "rsa:1024").certificate), /at least 2048 bits/],
  ]) assert.throws(() => recipientCertificate(given), says);
  assert.throws(() => recipientCertificate(base64(certificate), new Date(Date.now() + 8 * 24 * 3600 * 1000)), /not valid today/);
});

test("a private key is refused, called public, and not repeated", () => {
  for (const given of [key, certificate + key]) {
    assert.throws(() => recipientCertificate(base64(given)), (error) => /is public now/.test(error.message) && !error.message.includes(key.split("\n")[1]));
  }
});
