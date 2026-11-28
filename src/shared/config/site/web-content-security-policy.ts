/**
 * The policy a built document states about itself (the website's pages and the app folder's `index.html`).
 * A script runs only from the document's own origin, or inline when its text hashes to one of
 * `inlineScriptHashes`: the build computes them from the exact text it writes into the document
 * (`scripts/vite/inline-script-hash.ts`), so no other inline script, and no injected one, runs.
 */
export function webContentSecurityPolicy(inlineScriptHashes: readonly string[]): string {
  return [
    "default-src 'self'",
    ['script-src', "'self'", ...inlineScriptHashes.map((hash) => `'${hash}'`)].join(' '),
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self' ipc: http://ipc.localhost",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'none'",
  ].join('; ');
}
