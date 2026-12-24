import assert from 'node:assert/strict';
import { it } from 'node:test';

import { parseJsonRpcResponses } from './json-rpc-lines.mjs';

it('parses newline-delimited JSON-RPC responses and skips malformed lines', () => {
  assert.deepEqual(
    parseJsonRpcResponses('{"id":1,"result":{}}\nnot-json\n{"id":2,"error":{"message":"bad"}}\n'),
    [
      { id: 1, result: {} },
      { id: 2, error: { message: 'bad' } },
    ],
  );
});
