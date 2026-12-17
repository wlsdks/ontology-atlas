import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { llmChatErrorMessage } from './tauri-llm';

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

  it('folds a Rust Err(String) into one user-facing line', () => {
    // Rust now sends only the code (`src-tauri/src/coded_error.rs`). The sentence is chosen
    // here, the one side that knows the reader's language.
    const lookup = (code: string) => (code === 'no-response' ? '답을 받지 못했어요.' : undefined);
    expect(llmChatErrorMessage('no-response', lookup)).toBe('답을 받지 못했어요.');
    expect(llmChatErrorMessage('request-failed: broken pipe', lookup)).toBe('broken pipe');
    expect(llmChatErrorMessage(new Error('offline'))).toBe('offline');
  });
});
