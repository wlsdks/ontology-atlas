#!/usr/bin/env node
/**
 * Checks the certificate the trial app is encrypted for, and writes it down as PEM. The repository is public,
 * so anyone signed in to GitHub can download what a run uploads; only the holder of this certificate's
 * private key can open it.
 *
 *   RECIPIENT_CERTIFICATE=<base64 of one PEM certificate> node scripts/desktop-release/recipient-certificate.mjs --out=<file>
 */
import { X509Certificate } from "node:crypto";
import { writeFileSync } from "node:fs";

const SMALLEST_KEY_BITS = 2048;

/** The one certificate as PEM. Throws with what is wrong with it, never with what was given. */
export function recipientCertificate(value, now = new Date()) {
  const given = (value ?? "").replace(/\s+/g, "");
  if (!given) throw new Error("a run that signs needs recipient_certificate; docs/DESKTOP-MACOS.md shows how to make it");
  if (given.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(given)) throw new Error("recipient_certificate is not base64");
  const text = Buffer.from(given, "base64").toString("utf8");
  // What was typed into a run of a public repository is known to everyone.
  if (/PRIVATE KEY/.test(text)) throw new Error("recipient_certificate holds a private key, which is public now: delete that pair and make a new one");
  if (text.match(/-----BEGIN /g)?.length !== 1) throw new Error("recipient_certificate has to hold exactly one PEM certificate");
  let certificate;
  try {
    certificate = new X509Certificate(text);
  } catch {
    throw new Error("recipient_certificate holds no certificate that can be read");
  }
  const { asymmetricKeyType: kind, asymmetricKeyDetails: details } = certificate.publicKey;
  if (kind !== "rsa" || details.modulusLength < SMALLEST_KEY_BITS) throw new Error(`recipient_certificate needs an RSA key of at least ${SMALLEST_KEY_BITS} bits`);
  if (!(new Date(certificate.validFrom) <= now && now < new Date(certificate.validTo))) throw new Error("recipient_certificate is not valid today");
  return certificate.toString();
}

if (import.meta.main) {
  try {
    const out = process.argv.slice(2).find((one) => one.startsWith("--out="))?.slice("--out=".length);
    if (!out) throw new Error("name the file with --out=");
    writeFileSync(out, recipientCertificate(process.env.RECIPIENT_CERTIFICATE));
    console.log("[recipient-certificate] one certificate that can be encrypted for");
  } catch (error) {
    console.error(`[recipient-certificate] ${error.message}`);
    process.exitCode = 1;
  }
}
