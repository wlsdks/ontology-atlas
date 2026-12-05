import { segmentsBelow } from '@/features/acp-session';

/** The keys a tool names its file under, its own or inside an MCP call's arguments. */
const PATH_KEYS = ['file_path', 'filePath', 'path'] as const;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** The folder-relative, `/`-separated path a tool names, or null when it names none inside the folder. */
export function toolPathInFolder(rawInput: unknown, vaultRoot: string): string | null {
  const envelope = record(rawInput);
  const input = envelope && typeof envelope.tool === 'string' ? record(envelope.arguments) : envelope;
  const named = PATH_KEYS.map((key) => input?.[key]).find((value): value is string => typeof value === 'string' && value.trim() !== '');
  if (!named) return null;
  const absolute = /^[\\/~]/.test(named) || /^[A-Za-z]:/.test(named);
  const segments = absolute ? segmentsBelow(vaultRoot, named) : named.split(/[\\/]/).filter((segment) => segment !== '' && segment !== '.');
  if (!segments || segments.length === 0 || segments.includes('..')) return null;
  return segments.join('/').normalize('NFC');
}
