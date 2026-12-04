import type { OrganizationReport } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { reportIsEmpty } from './report-sections';

/** What the report view shows. */
export type ReportStage = 'reading' | 'failed' | 'nothing' | 'report';

/** A failed read is `failed` only when there is no report to keep; a kept report stays on screen. */
export function reportStage(report: OrganizationReport | null, failed: boolean): ReportStage {
  if (failed) return 'failed';
  if (!report) return 'reading';
  return reportIsEmpty(report) ? 'nothing' : 'report';
}
