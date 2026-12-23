import type { ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { WikiTemplateProblem } from "@/features/library";
import { useHeldValue, usePanelPresence } from "@/shared/lib/render-timing/use-presence";
import { Button, CONNECT_STAGE_LINK_CLASS, Tooltip } from "@/shared/ui";
import { DocumentBand, DocumentBandFold } from "@/widgets/docs-vault";

import type { PageBandContent, PageBandRow } from "../../model/reader/page-band";

/** Hands the page's own faults to the connected agent. */
export interface WikiPageFix {
  onPress: () => void;
  disabled: boolean;
  /** Every write of this turn stops at a permission card; the default mode answers for a page its check accepts. */
  askEveryWrite: boolean;
}

/** What there is to mend on the open page, over its text: one sentence and one press each. */
export function WikiPageBand({ content, onOpenSource, onMend, fix, onOpenChecks }: {
  content: PageBandContent | null;
  onOpenSource: (path: string) => void;
  /** Opens the page to write, at the fault's own line where it has one; absent where the page takes no write. */
  onMend: ((problem: WikiTemplateProblem) => void) | null;
  fix: WikiPageFix | null;
  onOpenChecks: () => void;
}) {
  const t = useTranslations("library");
  const shown = useHeldValue(content, content ? JSON.stringify([content.rows.map((row) => row.sentence), content.more]) : null);
  const { mounted, exiting } = usePanelPresence(content !== null);
  if (!shown || !mounted) return null;
  return (
    <DocumentBandFold exiting={exiting}>
      <DocumentBand data-testid="library-wiki-band" className="mt-6 py-3.5">
        <ul>
          {shown.rows.map((row, index) => (
            <li key={`${index} ${row.sentence}`} data-testid="library-wiki-band-row" className="flex min-h-9 items-center gap-4 py-1">
              <p className="min-w-0 flex-1 break-keep text-pretty text-body-lg leading-body text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{row.sentence}</p>
              <RowAct row={row} onOpenSource={onOpenSource} onMend={onMend} />
            </li>
          ))}
        </ul>
        {shown.more > 0 || fix ? (
          <div className="mt-1 flex min-h-7 items-center gap-4">
            {shown.more > 0 ? (
              <button type="button" data-testid="library-wiki-band-more" onClick={onOpenChecks} className={CONNECT_STAGE_LINK_CLASS}>
                {t("wikiReader.band.more", { count: shown.more })}
              </button>
            ) : null}
            {fix ? (
              <Tooltip content={t(fix.askEveryWrite ? "wiki.fixWithAgentTooltipAsk" : "wiki.fixWithAgentTooltip")}>
                <button type="button" data-testid="library-wiki-fix" disabled={fix.disabled} onClick={fix.onPress} className={`${CONNECT_STAGE_LINK_CLASS} ml-auto`}>
                  {t("wiki.fixWithAgent")}
                </button>
              </Tooltip>
            ) : null}
          </div>
        ) : null}
      </DocumentBand>
    </DocumentBandFold>
  );
}

function RowAct({ row, onOpenSource, onMend }: {
  row: PageBandRow;
  onOpenSource: (path: string) => void;
  onMend: ((problem: WikiTemplateProblem) => void) | null;
}) {
  const t = useTranslations("library");
  const tHead = useTranslations("vaultWidgets.documentHead");
  if (row.kind === "source") {
    return <Act testId="library-wiki-band-source" onPress={() => onOpenSource(row.path)}>{t("wikiReader.band.seeSource")}</Act>;
  }
  if (!onMend) return null;
  const { problem } = row;
  return (
    <Act testId="library-wiki-band-mend" onPress={() => onMend(problem)}>
      {problem.line === undefined ? t("wiki.fix") : tHead("fixLine", { line: problem.line })}
    </Act>
  );
}

function Act({ testId, onPress, children }: { testId: string; onPress: () => void; children: ReactNode }) {
  return (
    <Button size="sm" variant="outline" data-testid={testId} onClick={onPress} className="h-7 flex-none px-3">
      {children}
    </Button>
  );
}
