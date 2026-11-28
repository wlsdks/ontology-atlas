import { createHash } from 'node:crypto';

/**
 * The content-security-policy source that allows exactly this inline script: `sha256-` and the base64 of
 * the SHA-256 of the script's text, without the `<script>` tags and without a character changed. The
 * browser hashes the element's text as written, so the text hashed here must be the text the page carries.
 */
export function inlineScriptHash(scriptText: string): string {
  return `sha256-${createHash('sha256').update(scriptText, 'utf8').digest('base64')}`;
}
