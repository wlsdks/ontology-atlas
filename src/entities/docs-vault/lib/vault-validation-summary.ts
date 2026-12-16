import { createFolderMemory } from '@/shared/lib/vault-document/folder-memory';
import {
  judgeVaultDocument,
  summarizeVaultValidation,
  type VaultDocumentJudgement,
  type VaultValidationSummary,
} from '@/shared/lib/vault-document/validate-vault-document';
import type { VaultDoc, VaultManifest } from '../model/vault-manifest';

/** An unchanged file keeps its `VaultDoc`, so a save judges only the documents it replaced. */
const judgementByDocument = new WeakMap<VaultDoc, VaultDocumentJudgement>();

function judgementOf(doc: VaultDoc): VaultDocumentJudgement {
  let judgement = judgementByDocument.get(doc);
  if (!judgement) {
    judgement = judgeVaultDocument(doc);
    judgementByDocument.set(doc, judgement);
  }
  return judgement;
}

type IssueRow = VaultValidationSummary['issuesBySlug'][number];

function sameRow(a: IssueRow, b: IssueRow): boolean {
  if (a.slug !== b.slug) return false;
  if (a.issues === b.issues) return true;
  return a.issues.length === b.issues.length && a.issues.every((issue, at) => {
    const other = b.issues[at];
    return issue.code === other.code && issue.severity === other.severity && issue.message === other.message;
  });
}

const summaryByManifest = new WeakMap<VaultManifest, VaultValidationSummary>();
const lastSummary = createFolderMemory<VaultValidationSummary>();

/**
 * Every document's problems, parser diagnostics among them, for the map's row and the Settings
 * count alike. One summary per manifest; a save that changed no problem gives the same object back.
 * O(documents) lookups a save, and one document judged per changed file.
 */
export function vaultValidationSummary(manifest: VaultManifest): VaultValidationSummary {
  const cached = summaryByManifest.get(manifest);
  if (cached) return cached;
  let summary = summarizeVaultValidation(manifest.docs, judgementOf);
  const last = lastSummary.last(manifest.docs);
  const rows = summary.issuesBySlug;
  if (last && last.issuesBySlug.length === rows.length && last.issuesBySlug.every((row, at) => sameRow(row, rows[at]))) {
    summary = last;
  }
  lastSummary.keep(manifest.docs, summary);
  summaryByManifest.set(manifest, summary);
  return summary;
}
