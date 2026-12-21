import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

describe('what the page knows of a model send', () => {
  it('this file has no type or argument that carries a key, and no way to send', () => {
    // Keys flow only inside Rust; the contract breaks the moment the bridge
    // touches one. Same discipline as the source-reflection contract in
    // `tauri-secrets.ts`.
    const source = readFileSync(join(__dirname, 'tauri-llm.ts'), 'utf-8');
    expect(source).not.toMatch(/\bsecret\s*:/);
    expect(source).not.toMatch(/apiKey|api_key/);
    expect(source).not.toMatch(/invoke/);
  });
});
