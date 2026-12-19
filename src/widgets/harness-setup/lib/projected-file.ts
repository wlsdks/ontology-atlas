import { harnessReadClass, type HarnessReadClass } from '@/entities/agent-files';

/**
 * Files Atlas reads only a part of (`surface-exceptions.md`, the second exception): Rust hands the
 * page that part as one-line JSON or header lines, never the file as written. Pure.
 */
type ProjectedClass = Exclude<HarnessReadClass, 'text' | 'experiment-record' | 'not-allowed' | 'denied' | 'invalid'>;

const PROJECTED: ReadonlySet<HarnessReadClass> = new Set<ProjectedClass>([
  'claude-settings',
  'codex-hooks',
  'mcp-servers',
  'toml-mcp-headers',
  'package-scripts',
]);

/** The part of `path` Atlas reads, or `null` when it reads the whole text. */
export function projectedPart(path: string): ProjectedClass | null {
  const readClass = harnessReadClass(path);
  return PROJECTED.has(readClass) ? (readClass as ProjectedClass) : null;
}

/** A permission list arrives as one empty string per rule; it reads as its count. */
function countRules(value: unknown): unknown {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return value;
  const permissions = (value as Record<string, unknown>).permissions;
  if (permissions === null || typeof permissions !== 'object' || Array.isArray(permissions)) return value;
  const counted = Object.fromEntries(
    Object.entries(permissions).map(([key, rules]) => [key, Array.isArray(rules) ? rules.length : rules]),
  );
  return { ...value, permissions: counted };
}

/** The read part laid out on lines; header lines and text Atlas cannot parse stay as given. O(text). */
export function readableProjection(part: ProjectedClass, text: string): string {
  if (part === 'toml-mcp-headers') return text;
  try {
    return JSON.stringify(countRules(JSON.parse(text)), null, 2);
  } catch {
    return text;
  }
}
