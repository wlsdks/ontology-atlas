import { afterEach, describe, expect, it, vi } from 'vitest';
import { MessageChannel } from 'node:worker_threads';
import type { NativeAuditSource } from '../vault-folder/native-vault/tauri-audit-source';

const audit = vi.hoisted(() => ({ open: vi.fn() }));
vi.mock('../vault-folder/native-vault/tauri-audit-source', () => ({ openTauriAuditSource: audit.open }));
import { AuditReadError, readLlmAuditSummary, type LlmAuditEntry } from './llm-audit-log';

afterEach(() => audit.open.mockReset());
const vault = { rootPath: '/vault' } as unknown as FileSystemDirectoryHandle;
const row = (n: number) => JSON.stringify({ v: 1, at: String(n), provider: 'local', question: '결제 상태', scope: { nodes: ['elements/a', 42] }, durationMs: n });
/** What the screen gets for `row(n)`: written out, so a field let through or dropped is seen. */
const entry = (n: number, over: Partial<LlmAuditEntry> = {}): LlmAuditEntry => ({
  v: 1, at: String(n), provider: 'local', host: null, model: null, purpose: '', question: '결제 상태',
  scope: { nodes: ['elements/a'], promptChars: 0, vaultChars: 0 }, tools: null, payloadSha256: '',
  outcome: 'unknown', httpStatus: null, responseChars: null, durationMs: n, embed: null, download: null,
  ...over,
});
/** The app's audit source answering with `stream`; `null` opens no log. */
function source(stream: ReadableStream<Uint8Array> | null): NativeAuditSource {
  const opened: NativeAuditSource = stream
    ? { missing: false, stream, finish: async () => {}, cancel: async () => {} }
    : { missing: true, finish: async () => {}, cancel: async () => {} };
  audit.open.mockResolvedValue(opened);
  return opened;
}
function streamed(raw: string, size = 17) {
  const bytes = new TextEncoder().encode(raw);
  return new ReadableStream<Uint8Array>({ start(controller) {
    for (let i = 0; i < bytes.length; i += size) controller.enqueue(bytes.slice(i, i + size));
    controller.close();
  } });
}

describe('audit count and tail reader', () => {
  it.each([1, 2, 7, 128])('keeps the whole count and last five facts across %i-byte chunks', async size => {
    const raw = Array.from({ length: 30 }, (_, n) => row(n)).join('\r\n');
    source(streamed(raw, size));
    const result = await readLlmAuditSummary(vault, { limit: 5 });
    expect(result).toEqual({ total: 30, entries: [25, 26, 27, 28, 29].map((n) => entry(n)) });
  });

  it('matches admission, legacy fields and unknown outcomes without counting broken records', async () => {
    const raw = ['null', '[]', 'false', '{ broken', '{"v":2,"at":"x","provider":"p"}',
      '{"v":1,"at":"","provider":""}', row(1),
      '{"v":1,"at":"x","provider":"p","outcome":"future","tools":[],"scope":null}', '', row(2)].join('\n');
    // The line with two empty names, both rows and the one of a future outcome.
    const future = entry(0, { at: 'x', provider: 'p', question: null, tools: [], durationMs: null, scope: { nodes: [], promptChars: 0, vaultChars: 0 } });
    source(streamed(raw));
    expect(await readLlmAuditSummary(vault, { limit: 2 })).toEqual({ total: 4, entries: [future, entry(2)] });
    source(streamed(raw));
    expect(await readLlmAuditSummary(vault, { limit: 0 })).toEqual({ total: 4, entries: [] });
  });

  it('returns empty when the folder has no log or the handle is no folder of the app', async () => {
    source(null);
    expect(await readLlmAuditSummary(vault)).toEqual({ total: 0, entries: [] });
    audit.open.mockResolvedValue(null);
    expect(await readLlmAuditSummary(vault)).toEqual({ total: 0, entries: [] });
  });

  it('does not open the log for a cancelled request', async () => {
    const controller = new AbortController(); controller.abort();
    expect(await readLlmAuditSummary(vault, { signal: controller.signal })).toEqual({ total: 0, entries: [] });
    expect(audit.open).not.toHaveBeenCalled();
  });

  it('reads nothing when cancelled while the log opens', async () => {
    const controller = new AbortController();
    const pull = vi.fn();
    let resolve!: (opened: NativeAuditSource) => void;
    audit.open.mockReturnValue(new Promise(done => { resolve = done; }));
    const pending = readLlmAuditSummary(vault, { signal: controller.signal });
    await vi.waitFor(() => expect(resolve).toBeTypeOf('function'));
    controller.abort();
    resolve({ missing: false, stream: new ReadableStream<Uint8Array>({ pull }, { highWaterMark: 0 }), finish: async () => {}, cancel: async () => {} });
    expect(await pending).toEqual({ total: 0, entries: [] });
    expect(pull).not.toHaveBeenCalled();
  });

  it('cancels a pending stream and never returns a partial count', async () => {
    const controller = new AbortController(); const cancel = vi.fn();
    source(new ReadableStream<Uint8Array>({ start(stream) { stream.enqueue(new TextEncoder().encode(row(1) + '\n')); }, cancel }));
    const pending = readLlmAuditSummary(vault, { signal: controller.signal });
    await vi.waitFor(() => expect(audit.open).toHaveBeenCalled());
    controller.abort();
    await vi.waitFor(() => expect(cancel).toHaveBeenCalled());
    expect(await pending).toEqual({ total: 0, entries: [] });
  });

  it('discards partial results when a stream fails after valid rows', async () => {
    let pulled = false;
    source(new ReadableStream<Uint8Array>({ pull(controller) {
      if (pulled) controller.error(new Error('interrupted read'));
      else { pulled = true; controller.enqueue(new TextEncoder().encode(row(1) + '\n')); }
    } }));
    await expect(readLlmAuditSummary(vault)).rejects.toBeInstanceOf(AuditReadError);
  });

  it.each([-1, Infinity, NaN, 1.5])('rejects invalid tail limit %s before file access', async limit => {
    await expect(readLlmAuditSummary(vault, { limit })).rejects.toThrow(RangeError);
    expect(audit.open).not.toHaveBeenCalled();
  });

  it('lets a dismissal task cancel processing of a single large incoming chunk', async () => {
    const controller = new AbortController();
    const raw = Array.from({ length: 50000 }, (_, n) => row(n)).join('\n');
    source(streamed(raw, new TextEncoder().encode(raw).byteLength));
    const pending = readLlmAuditSummary(vault, { signal: controller.signal });
    const channel = new MessageChannel();
    channel.port1.on('message', () => { controller.abort(); channel.port1.close(); channel.port2.close(); });
    channel.port2.postMessage(null);
    expect(await pending).toEqual({ total: 0, entries: [] });
  });

  it('limits decoding work even when the file adapter supplies one large chunk', async () => {
    const raw = Array.from({ length: 5000 }, (_, n) => row(n)).join('\n');
    const decode = vi.spyOn(TextDecoder.prototype, 'decode');
    try {
      source(streamed(raw, new TextEncoder().encode(raw).byteLength));
      expect((await readLlmAuditSummary(vault)).total).toBe(5000);
      const inputs = decode.mock.calls.map(([bytes]) => bytes?.byteLength ?? 0);
      expect(inputs.length).toBeGreaterThan(1);
      expect(Math.max(...inputs)).toBeLessThanOrEqual(64 * 1024);
    } finally { decode.mockRestore(); }
  });

  it('drops unsupported large fields while preserving the final typed record', async () => {
    const raw = JSON.stringify({ v: 1, at: 'now', provider: 'local', response: 'x'.repeat(100000), tools: [], scope: { nodes: ['elements/a'] } });
    source(streamed(raw, 65536));
    expect(await readLlmAuditSummary(vault)).toEqual({
      total: 1, entries: [entry(0, { at: 'now', question: null, tools: [], durationMs: null })],
    });
  });

  it('keeps the order of the file when closing lines push the first ones out of the tail', async () => {
    const line = (at: string, embed?: Record<string, unknown>) => JSON.stringify({ v: 1, at, provider: 'local', ...(embed ? { embed } : {}) });
    source(streamed([
      line('1', { run: 'a', phase: 'start' }), line('2', { run: 'a', phase: 'close' }),
      line('3', { run: 'b', phase: 'start' }), line('4', { run: 'b', phase: 'close' }), line('5'),
    ].join('\n')));
    const read = await readLlmAuditSummary(vault, { limit: 4 });
    expect(read.total).toBe(3);
    expect(read.entries.map(({ at }) => at)).toEqual(['2', '4', '5']);
  });

  it('keeps the order of the file when closing lines push the first ones out of the tail', async () => {
    const line = (at: string, embed?: Record<string, unknown>) => JSON.stringify({ v: 1, at, provider: 'local', ...(embed ? { embed } : {}) });
    source(streamed([
      line('1', { run: 'a', phase: 'start' }), line('2', { run: 'a', phase: 'close' }),
      line('3', { run: 'b', phase: 'start' }), line('4', { run: 'b', phase: 'close' }), line('5'),
    ].join('\n')));
    const read = await readLlmAuditSummary(vault, { limit: 4 });
    expect(read.total).toBe(3);
    expect(read.entries.map(({ at }) => at)).toEqual(['2', '4', '5']);
  });
});
