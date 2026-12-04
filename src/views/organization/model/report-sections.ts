import type { OrganizationReport } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/** The report's six sections, in the order the page shows them and the Markdown writes them. */
export const REPORT_SECTIONS = ['paperAndPractice', 'moreThanOneAnswer', 'heldByNoOne', 'goalsPull', 'notKnown', 'pastDue'] as const;

export type ReportSectionName = (typeof REPORT_SECTIONS)[number];

/** Every section of the report is empty: there is nothing to hand over. */
export function reportIsEmpty(report: OrganizationReport): boolean {
  return REPORT_SECTIONS.every((section) => report[section].length === 0);
}
