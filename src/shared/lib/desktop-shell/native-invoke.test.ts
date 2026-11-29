// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { nativeInvoke } from './native-invoke';

const runtime = globalThis as { isTauri?: boolean };

afterEach(() => {
  delete runtime.isTauri;
});

describe('nativeInvoke', () => {
  it('is absent where no window exists, as in the website prerender', () => {
    expect(typeof window).toBe('undefined');
    expect(nativeInvoke()).toBeNull();
  });

  it('is the command channel once the app runtime marks the global', () => {
    runtime.isTauri = true;
    expect(nativeInvoke()).toBeTypeOf('function');
  });
});
