import { segmentsBelow, type AcpEvent } from '@/features/acp-session';

/** The keys a reading tool names its file under, its own or inside an MCP call's arguments. */
const PATH_KEYS = ['file_path', 'filePath', 'path'] as const;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** The folder-relative, `/`-separated path a reading tool names, or null when it names none inside the folder. */
function pathRead(rawInput: unknown, vaultRoot: string): string | null {
  const envelope = record(rawInput);
  const input = envelope && typeof envelope.tool === 'string' ? record(envelope.arguments) : envelope;
  const named = PATH_KEYS.map((key) => input?.[key]).find((value): value is string => typeof value === 'string' && value.trim() !== '');
  if (!named) return null;
  const absolute = /^[\\/~]/.test(named) || /^[A-Za-z]:/.test(named);
  const segments = absolute ? segmentsBelow(vaultRoot, named) : named.split(/[\\/]/).filter((segment) => segment !== '' && segment !== '.');
  if (!segments || segments.length === 0 || segments.includes('..')) return null;
  return segments.join('/').normalize('NFC');
}

/**
 * The sent sources a read-the-sources turn shows it read, for the read log. Only a turn that
 * completed logs anything; a source that was sent and that no completed read names stays unread,
 * so the next press offers it again.
 */
export function sourcesReadInTurn(
  end: { outcome: 'completed' | 'cancelled' | 'failed'; events: readonly AcpEvent[] },
  sent: readonly string[],
  vaultRoot: string,
): string[] {
  if (end.outcome !== 'completed') return [];
  const read = new Set<string>();
  for (const event of end.events) {
    if (event.kind !== 'tool' || event.status !== 'completed' || event.toolKind.trim().toLowerCase() !== 'read') continue;
    const path = pathRead(event.rawInput, vaultRoot);
    if (path) read.add(path);
  }
  return sent.filter((source) => read.has(source.normalize('NFC')));
}
