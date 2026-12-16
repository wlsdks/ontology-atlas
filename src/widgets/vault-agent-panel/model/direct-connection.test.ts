import { describe, expect, it } from 'vitest';

import { directConnection } from './direct-connection';

describe('directConnection', () => {
  it('names nothing before a key or a model is set up', () => {
    expect(directConnection(null, null)).toEqual({ kind: 'none' });
  });

  it('reaches a vendor at its official host and claims no model', () => {
    expect(directConnection('anthropic', null)).toEqual({ kind: 'key', provider: 'anthropic', host: 'api.anthropic.com' });
  });

  it.each([
    ['http://localhost:11434/v1', true],
    ['http://127.0.0.1:1234', true],
    ['http://[::1]:8080', true],
    ['http://gpu-box.lan:11434', false],
    ['http://127.0.0.1.example.com', false],
  ])('a local model at %s is on this computer: %s', (baseUrl, onThisComputer) => {
    const connection = directConnection('local', { baseUrl, model: 'qwen3:8b' });
    expect(connection).toMatchObject({ kind: 'local', model: 'qwen3:8b', onThisComputer });
  });
});
