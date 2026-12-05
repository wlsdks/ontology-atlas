import type { OrganizationReport } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

/**
 * The report's seven sections, in the order the page shows them and the Markdown writes them. The
 * goals' numbers come first: whether they moved is what the engagement is judged by, and the
 * findings after them say what in the organization stands in the way.
 */
export const REPORT_SECTIONS = ['measures', 'paperAndPractice', 'moreThanOneAnswer', 'heldByNoOne', 'goalsPull', 'notKnown', 'pastDue'] as const;

export type ReportSectionName = (typeof REPORT_SECTIONS)[number];

/** Every section of the report is empty: there is nothing to hand over. */
export function reportIsEmpty(report: OrganizationReport): boolean {
  return REPORT_SECTIONS.every((section) => report[section].length === 0);
}
