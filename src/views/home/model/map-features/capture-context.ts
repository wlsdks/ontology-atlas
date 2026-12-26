import type { VaultDoc } from '@/entities/docs-vault';
import type { AnalysisCaptureContext } from '@/features/acp-session';

import type { QuestionBasis } from './panel-questions';

/** Under what the answer to a panel's question is kept; null when it is asked of another folder, or its project is another one now. */
export function questionCaptureContext(
  base: AnalysisCaptureContext,
  basis: QuestionBasis | null,
  vaultPath: string | null,
  docs: readonly VaultDoc[],
): AnalysisCaptureContext | null {
  const record = basis?.vaultPath === vaultPath ? basis?.record : null;
  if (!record) return null;
  const { projectSlug, projectUid, targetSlugs, sourceFingerprint } = record;
  const project = docs.find((doc) => doc.slug === projectSlug && doc.frontmatter.kind === 'project');
  if (project?.frontmatter.uid !== projectUid) return null;
  return { ...base, scope: { projectSlug, projectUid, targetSlugs: [...targetSlugs], profileSlug: null }, sourceFingerprint };
}
