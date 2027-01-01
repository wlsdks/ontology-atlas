import { useMemo } from "react";
import { useTranslations } from "use-intl";
import { useOntologyKindLabel } from "@/entities/ontology-class";
import type { DocumentProblems, IssueSeverity } from "@/shared/lib/open-vault/validation-protocol";
import { mapVaultIssueCodeToPlainMessage, type VaultIssuePlainMessageDict } from "@/shared/lib/vault-document/vault-issue-plain-message";
import { cn } from "@/shared/lib/cn";
import { CONNECT_STAGE_LINK_CLASS } from "@/shared/ui";
import { useReferrerListName } from "../../model/use-doc-write-actions";

const DANGLING_NAMED_MAX = 3;

/** The parts a concept's text still lacks, in the order a person writes them. */
const MISSING_PARTS = [
  ["definition-missing", "definition"],
  ["boundary-missing", "boundary"],
  ["uncertainty-missing", "uncertainty"],
] as const;

const isMissingPart = (code: string) => MISSING_PARTS.some(([part]) => part === code);

/** The parts still missing, named in one line; `null` when the text has them all. */
export function useMissingParts(problems: DocumentProblems | null): string | null {
  const t = useTranslations("docsVault.documentEnd.missing");
  const codes = new Set(problems?.issues.map(({ code }) => code));
  const parts = MISSING_PARTS.filter(([code]) => codes.has(code)).map(([, part]) => t(part));
  if (parts.length === 0) return null;
  const line = parts.join(t("separator"));
  return line.charAt(0).toUpperCase() + line.slice(1);
}

/** One row per sentence: two findings with one code read alike, so the row says how many it stands for. */
function rowsOf(issues: DocumentProblems["issues"]) {
  const rows = new Map<string, { code: string; severity: IssueSeverity; count: number }>();
  for (const { code, severity } of issues) {
    const row = rows.get(`${severity} ${code}`);
    if (row) row.count += 1;
    else rows.set(`${severity} ${code}`, { code, severity, count: 1 });
  }
  return [...rows.values()];
}

/** Whether `ValidationIssueRows` has anything to say; the missing parts are a line of their own. */
export function hasIssueRows(problems: DocumentProblems): boolean {
  return problems.dangling.length > 0 || problems.misfiled.length > 0 || problems.issues.some(({ code }) => !isMissingPart(code));
}

interface Props {
  problems: DocumentProblems;
  /** Where the folder warning's one-press move would send the document, or null. */
  kindFolderTarget: string | null;
  editing: boolean;
  onMoveToKindFolder?: (target: string) => void;
  /** Absent where the folder takes no write. */
  onGiveUid?: () => void;
}

/** What the folder check says of a document, a sentence each: findings, dangling references, misfiled entries. */
export function ValidationIssueRows({
  problems: { issues: validationIssues, dangling: danglingRefs, misfiled: misfiledRefs },
  kindFolderTarget,
  editing,
  onMoveToKindFolder,
  onGiveUid,
}: Props) {
  const t = useTranslations("docsVault.frontmatterBlock");
  const kindLabel = useOntologyKindLabel();
  const listName = useReferrerListName();
  const issueMessageDict = useMemo<VaultIssuePlainMessageDict>(
    () => ({
      "unclosed-frontmatter": t("validatorIssues.unclosedFrontmatter"),
      "not-utf8": t("validatorIssues.notUtf8"),
      "empty-kind": t("validatorIssues.emptyKind"),
      "missing-kind": t("validatorIssues.missingKind"),
      "unknown-kind": t("validatorIssues.unknownKind"),
      "missing-expected-field": t("validatorIssues.missingExpectedField"),
      "non-canonical-graph-array": t("validatorIssues.nonCanonicalGraphArray"),
      "parse-zero-keys": t("validatorIssues.parseZeroKeys"),
      "missing-uid": t("validatorIssues.missingUid"),
      "invalid-uid": t("validatorIssues.invalidUid"),
      "duplicate-uid": t("validatorIssues.duplicateUid"),
      "duplicate-slug": t("validatorIssues.duplicateSlug"),
      "orphaned-relation-note": t("validatorIssues.orphanedRelationNote"),
      "swallowed-relation-note": t("validatorIssues.swallowedRelationNote"),
      "invalid-merged-uids": t("validatorIssues.invalidMergedUids"),
      "non-canonical-merged-uids": t("validatorIssues.nonCanonicalMergedUids"),
      "malformed-frontmatter-line": t("validatorIssues.malformedFrontmatterLine"),
      "malformed-quoted-scalar": t("validatorIssues.malformedQuotedScalar"),
      "epistemic-exclusion": t("validatorIssues.epistemicExclusion"),
      "slug-outside-kind-folder": t("validatorIssues.slugOutsideKindFolder"),
      "folder-only-evidence": t("validatorIssues.folderOnlyEvidence"),
      "dependency-unwitnessed": t("validatorIssues.dependencyUnwitnessed"),
    }),
    [t],
  );

  const issues = validationIssues.filter(({ code }) => !isMissingPart(code));
  const countOf = (count: number) => (count > 1 ? ` ×${count}` : null);
  if (issues.length === 0 && danglingRefs.length === 0 && misfiledRefs.length === 0) return null;
  return (
    <div
      data-testid="doc-frontmatter-validator-warnings"
      aria-label={t("validatorWarningsAriaLabel")}
      className="flex flex-col gap-1.5 font-sans text-body leading-body text-[color:var(--color-text-secondary)]"
    >
      {rowsOf(issues).map((issue) => (
        <div
          key={`${issue.severity}-${issue.code}`}
          data-testid="doc-frontmatter-issue"
          data-severity={issue.severity}
          data-issue-code={issue.code}
          className="flex items-baseline gap-3"
        >
          <p className="min-w-0 flex-1">
            {mapVaultIssueCodeToPlainMessage(issue.code, issueMessageDict)}
            {countOf(issue.count)}
          </p>
          {issue.code === "slug-outside-kind-folder" && kindFolderTarget && !editing ? (
            <button
              type="button"
              onClick={() => onMoveToKindFolder?.(kindFolderTarget)}
              data-testid="doc-frontmatter-move-to-kind-folder"
              className={cn(CONNECT_STAGE_LINK_CLASS, "flex-none")}
            >
              {t("moveToKindFolder", {
                folder: `${kindFolderTarget.slice(0, kindFolderTarget.lastIndexOf("/") + 1)}`,
              })}
            </button>
          ) : null}
          {issue.code === "missing-uid" && onGiveUid && !editing ? (
            <button type="button" onClick={onGiveUid} data-testid="doc-frontmatter-give-uid" className={cn(CONNECT_STAGE_LINK_CLASS, "flex-none")}>
              {t("giveUid")}
            </button>
          ) : null}
        </div>
      ))}
      {danglingRefs.length > 0 ? (
        <div
          data-testid="doc-frontmatter-issue"
          data-severity="warning"
          data-issue-code="dangling-graph-reference"
        >
          <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {t("danglingRefs", {
              count: danglingRefs.length,
              names: danglingRefs.slice(0, DANGLING_NAMED_MAX).join(", "),
              more:
                danglingRefs.length > DANGLING_NAMED_MAX
                  ? t("danglingRefsMore", { count: danglingRefs.length - DANGLING_NAMED_MAX })
                  : "",
            })}
          </p>
        </div>
      ) : null}
      {misfiledRefs.length > 0 ? (
        <div
          data-testid="doc-frontmatter-issue"
          data-severity="warning"
          data-issue-code="kind-list-mismatch"
        >
          <p className="min-w-0 flex-1 [overflow-wrap:anywhere]">
            {t("misfiledRefs", {
              count: misfiledRefs.length,
              names: misfiledRefs
                .slice(0, DANGLING_NAMED_MAX)
                .map((ref) =>
                  t("misfiledRefName", {
                    ref: ref.token,
                    kind: kindLabel(ref.kind),
                    list: listName(ref.key),
                  }),
                )
                .join(", "),
              more:
                misfiledRefs.length > DANGLING_NAMED_MAX
                  ? t("danglingRefsMore", { count: misfiledRefs.length - DANGLING_NAMED_MAX })
                  : "",
            })}
          </p>
        </div>
      ) : null}
    </div>
  );
}
