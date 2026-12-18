import { synthesizeEvidenceStates, synthesizeVaultGraph, type SynthVaultOptions } from './synth-vault';

const PLURAL = { project: '', domain: 'domains/', capability: 'capabilities/', element: 'elements/' } as const;

export interface SynthFolder {
  /** The notes by path. */
  files: Record<string, string>;
  /** What Git says last changed each note and each file a note names, by path; empty when none names one. */
  changes: Record<string, { exists: boolean; isDir: boolean; lastChangedAt: string | null }>;
}

const CODE_BEFORE = '2026-01-01T00:00:00Z';
const NOTE_AT = '2026-02-01T00:00:00Z';
const CODE_AFTER = '2026-03-01T00:00:00Z';

/**
 * The synthetic folder of `total` concepts: the graph `synthesizeVaultGraph` makes, written as a
 * person's folder states it, so Rust reads it as any other. A concept's id in the app is its kind
 * and its name (`capability:synth-cap-0`). With `staleShare`, capabilities name a source file, and
 * that share of those files changed after the note did. O(concepts + relations).
 */
export function synthFolder(total: number, { staleShare, ...options }: SynthVaultOptions & { staleShare?: number } = {}): SynthFolder {
  const { nodes, edges } = synthesizeVaultGraph(total, options);
  const slugOf = new Map(nodes.map((node) => [node.id, `${PLURAL[node.kind as keyof typeof PLURAL]}${node.id}`]));
  const kindOf = new Map(nodes.map((node) => [node.id, node.kind]));
  const stated = new Map(nodes.map((node) => [node.id, new Map<string, string[]>()]));
  for (const { from, to, type } of edges) {
    const field = type === 'depends_on' ? 'dependencies' : { domain: 'domains', capability: 'capabilities' }[kindOf.get(to) as string] ?? 'elements';
    const fields = stated.get(from)!;
    const list = fields.get(field);
    if (list) list.push(slugOf.get(to)!);
    else fields.set(field, [slugOf.get(to)!]);
  }
  const capabilities = nodes.filter((node) => node.kind === 'capability').map((node) => node.id);
  const evidence = synthesizeEvidenceStates(staleShare === undefined ? [] : capabilities, staleShare ?? 0);
  const changes: SynthFolder['changes'] = {};
  for (const [id, state] of evidence) {
    changes[`${slugOf.get(id)}.md`] = { exists: true, isDir: false, lastChangedAt: NOTE_AT };
    changes[`src/${id}.ts`] = { exists: true, isDir: false, lastChangedAt: state === 'stale' ? CODE_AFTER : CODE_BEFORE };
  }
  const files = Object.fromEntries(
    nodes.map((node, at) => {
      const slug = slugOf.get(node.id)!;
      const lists = [...stated.get(node.id)!].map(([field, slugs]) => `${field}: [${slugs.join(', ')}]\n`).join('');
      const source = evidence.has(node.id) ? `path: src/${node.id}.ts\n` : '';
      const uid = `00000000-0000-4000-8000-${at.toString(16).padStart(12, '0')}`;
      return [`${slug}.md`, `---\nuid: ${uid}\nslug: ${slug}\nkind: ${node.kind}\ntitle: ${node.title}\n${source}${lists}---\n\n${node.title}.\n`];
    }),
  );
  return { files, changes };
}

/**
 * The folder a map address asks the faked runtime for: `?synth=<concepts>`, with `synthDeps=1` for
 * the dependencies, `synthShape=layered` and `synthEvidence=<stale per cent>`; `null` for any other.
 */
export function synthFolderOfAddress(search: string): SynthFolder | null {
  const params = new URLSearchParams(search);
  const total = Number(params.get('synth') ?? Number.NaN);
  if (!Number.isFinite(total)) return null;
  const stale = params.get('synthEvidence');
  return synthFolder(total, {
    dependencies: params.get('synthDeps') === '1',
    shape: params.get('synthShape') === 'layered' ? 'layered' : 'uniform',
    ...(stale === null ? {} : { staleShare: Number(stale) / 100 }),
  });
}
