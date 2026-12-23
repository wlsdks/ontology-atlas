import { useDocumentProblems } from "@/features/vault-ontology";
import { ValidationIssueRows } from "./ValidationIssueRows";

/** What keeps the app from reading a saved file as the concept its writer meant. */
const UNREAD_CODES: ReadonlySet<string> = new Set([
  "unclosed-frontmatter",
  "empty-kind",
  "unknown-kind",
  "parse-zero-keys",
  "malformed-frontmatter-line",
  "malformed-quoted-scalar",
]);

/** Says beside the editor what the app could not read of the file as last saved. */
export function UnreadFrontmatterNotice({ slug }: { slug: string }) {
  const issues = useDocumentProblems(slug, null)?.issues.filter(({ code }) => UNREAD_CODES.has(code)) ?? [];
  return (
    <div role="status" className="mx-auto max-w-[var(--measure-doc-column)] px-10">
      {issues.length > 0 ? (
        <div data-testid="docs-editor-unread" className="pb-4">
          <ValidationIssueRows problems={{ issues, dangling: [], misfiled: [] }} kindFolderTarget={null} editing />
        </div>
      ) : null}
    </div>
  );
}
