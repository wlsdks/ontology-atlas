import { describe, expect, it } from 'vitest';

import { checkLineOf } from './check-line';

describe('checkLineOf', () => {
  const line = 'ATLAS-CHECK-RESULT {"check":"pnpm test","old":"fail","new":"pass"}';

  it('takes the last result line, unquoted, and none when the agent wrote none', () => {
    expect(checkLineOf(`The brief asks for ATLAS-CHECK-RESULT lines.\nATLAS-CHECK-RESULT {"old":"x"}\n  \`${line}\`  `)).toBe(line);
    expect(checkLineOf('Both passed.')).toBeNull();
  });
});
