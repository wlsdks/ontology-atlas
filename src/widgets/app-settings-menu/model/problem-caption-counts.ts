import type { ProblemCounts } from '@/shared/lib/open-vault/validation-protocol';
import type { ValidationSummary } from './agent-setup/agent-setup-status';

/** The counts a caption names; null when there is nothing to name, or no answer yet. */
export function problemCaptionCounts(counts: ProblemCounts | null): ValidationSummary | null {
  if (!counts || (counts.errors === 0 && counts.warnings === 0)) return null;
  return { errorCount: counts.errors, warningCount: counts.warnings };
}
