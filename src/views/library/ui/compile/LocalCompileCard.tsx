import { useTranslations } from "use-intl";
import { useId, useState } from "react";
import { AlertTriangle, FileText } from "lucide-react";

import type { CompileCardRow, LocalCompileSession } from "@/features/vault-agent";
import { describeWikiProblem } from "@/features/library";
import { cn } from "@/shared/lib/cn";
import { toErrorMessage } from "@/shared/lib/failures/error-message";
import { useFailureSentence } from "@/shared/lib/failures/use-failure-sentence";
import { Button } from "@/shared/ui";
import { FailureDetails } from "@/shared/ui/status/failure-details";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { BrandWaitingMark } from '@/shared/ui/marks/moru/brand-waiting-mark';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import { codedTurnFailure, compileFailureReason } from "./compile-failure-reason";

/**
 * The card the local Compile turn ends at, under step two: per page the path, sections, citations
 * and sources. A page that failed validation has no button and says each fault in words. Both
 * decision buttons stay outside the scroller.
 */
export function LocalCompileCard({
  session,
  model,
  t,
}: {
  session: LocalCompileSession;
  /** The runner's model name, so "who wrote this" is answered before the buttons. */
  model: string;
  t: ReturnType<typeof useTranslations<"library">>;
}) {
  if (session.status === "running") {
    return (
      <div
        data-testid="library-local-compile-running"
        className="flex items-center gap-2 rounded-panel border border-[color:var(--color-indigo-line-a35)] bg-[color:var(--color-indigo-a08)] p-[var(--card-pad)]"
      >
        <BrandWaitingMark active motion="compile" />
        <p className="min-w-0 flex-1 text-label leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">
          {t("localCompile.runningWith", { model, count: session.targets.length })}{" "}
          {t("localCompile.running")}
        </p>
        <Button variant="ghost" onClick={session.stop} data-testid="library-local-compile-stop">
          {t("localCompile.stop")}
        </Button>
      </div>
    );
  }

  if (session.status === "written") {
    return (
      <p
        data-testid="library-local-compile-written"
        className="rounded-panel border border-[color:var(--color-success-a35)] bg-[color:var(--color-success-a12)] p-[var(--card-pad)] text-label leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]"
      >
        {t("localCompile.written", { paths: session.writtenPaths.join(", ") })}
      </p>
    );
  }

  if (session.status === "failed") return <FailedCard session={session} t={t} />;

  const card = session.card;
  if (!card || (session.status !== "waiting" && session.status !== "applying")) return null;

  return (
    <div
      data-testid="library-local-compile-card"
      className="flex max-h-[60vh] min-h-0 flex-col gap-3 rounded-panel border border-[color:var(--color-indigo-a28)] bg-[color:var(--color-indigo-a08)] p-[var(--card-pad)]"
    >
      <div className="atlas-scroll-quiet flex min-h-0 shrink flex-col gap-3 overflow-y-auto">
        <h4 className="text-body font-[var(--font-weight-emphasis)] leading-title text-[color:var(--color-text-primary)]">
          {t(card.rows.length === 0 ? "localCompile.nothingTitle" : "localCompile.title")}
        </h4>
        {card.rows.length > 0 && session.endedBy === "round-cap" ? (
          <p data-testid="library-local-compile-cut-short" className="text-label leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">{t("localCompile.cutShort")}</p>
        ) : null}
        {card.rows.map((row) => (
          <CompileRow
            key={row.path}
            row={row}
            t={t}
            // `before` is carried on the row by the consent-card model. Keep the
            // proposal fallback for older fixtures and for a card assembled by a
            // caller that has not yet populated that field; both values are the same
            // snapshot when the model is current.
            before={row.before ?? card.proposal?.changes.flatMap((change) => change.files).find((file) => file.path === row.path)?.before ?? null}
          />
        ))}
        {card.rows.length === 0 ? (
          <p data-testid="library-local-compile-nothing" className="text-label leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]">
            {t(session.endedBy ? `localCompile.nothingBy.${session.endedBy}` : "localCompile.nothing")}
          </p>
        ) : (
          <p className="text-caption leading-body text-[color:var(--color-text-quaternary)] [word-break:keep-all]">
            {t("localCompile.noSnapshot")}
          </p>
        )}
      </div>

      {/* Outside the scroller: the two decisions must never scroll away from the reading. */}
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
        <Button variant="ghost" onClick={session.dismiss} disabled={session.status === 'applying'} data-testid="library-local-compile-deny">
          {t(card.rows.length === 0 ? "localCompile.close" : "localCompile.deny")}
        </Button>
        {card.proposal ? (
          <Button
            variant="primary"
            data-testid="library-local-compile-allow"
            busy={session.status === "applying"}
            busyLabel={t("localCompile.applying")}
            onClick={() => void session.allow()}
          >
            {t("localCompile.allowCount", { count: card.writableCount })}
          </Button>
        ) : null}
      </div>
    </div>
  );
}

/** Why it stopped and what to do, then what was saved before that; what the runner or the folder answered waits in Details. */
function FailedCard({ session, t }: { session: LocalCompileSession; t: ReturnType<typeof useTranslations<"library">> }) {
  const tFailure = useTranslations("agentTalk.trouble");
  const failureSentence = useFailureSentence();
  const { failure, refreshFailure } = session;
  const reason = compileFailureReason(failure, failureSentence, t);
  const said = [
    failure?.kind === "turn" && failure.detail
      ? codedTurnFailure(failure, failureSentence) === null ? t("localCompile.runnerSaid", { detail: failure.detail }) : failure.detail
      : null,
    failure?.kind === "thrown" ? toErrorMessage(failure.error) : null,
    refreshFailure ? toErrorMessage(refreshFailure.thrown) : null,
  ].filter((line) => line !== null).join("\n");
  return (
    <div
      data-testid="library-local-compile-failed"
      className="flex flex-col gap-1 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-[var(--card-pad)] text-label leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]"
    >
      <p>
        {t("localCompile.failed", { reason })}
        {session.writtenPaths.length ? <> {t("localCompile.partialWrites", { paths: session.writtenPaths.join(", ") })}</> : null}
        {refreshFailure ? <> {t("localCompile.refreshFailed")}</> : null}
      </p>
      <FailureDetails label={tFailure("details")} raw={said} />
    </div>
  );
}

/** One proposed page. The same shell whether it is writable or refused; only the body differs. */
function CompileRow({
  row,
  t,
  before,
}: {
  row: CompileCardRow;
  t: ReturnType<typeof useTranslations<"library">>;
  before: string | null;
}) {
  const [reviewOpen, setReviewOpen] = useState(row.replaces);
  const [version, setVersion] = useState<'before' | 'after'>('after');
  const reviewId = useId();
  return (
    <section
      data-testid="library-local-compile-row"
      data-page-ok={row.ok}
      className={cn(
        "rounded-chip border bg-[color:var(--color-panel)] p-3",
        row.ok
          ? "border-[color:var(--color-border-soft)]"
          : "border-[color:var(--color-amber-source-a35)]",
      )}
    >
      <div className="flex items-center gap-2">
        {row.ok ? (
          <FileText
            size={ICON_SIZE.sm}
            aria-hidden
            className="flex-none text-[color:var(--color-text-quaternary)]"
          />
        ) : (
          <AlertTriangle
            size={ICON_SIZE.sm}
            aria-hidden
            className="flex-none text-[color:var(--color-status-warning)]"
          />
        )}
        <span className="min-w-0 flex-1 truncate font-mono text-label text-[color:var(--color-text-primary)]">
          {row.path}
        </span>
        {row.replaces ? (
          <span className="flex-none text-caption text-[color:var(--color-text-quaternary)]">
            {t("localCompile.replaces")}
          </span>
        ) : null}
      </div>

      {row.ok ? (
        <dl className="mt-2 flex flex-col gap-1">
          <Fact
            label={t("localCompile.sectionsLabel")}
            value={row.sections
              .map((section) =>
                t("localCompile.sectionEntry", { name: section.name, count: section.entries }),
              )
              .join(" · ")}
          />
          <Fact label={t("localCompile.citationsLabel")} value={String(row.citationCount)} />
          <Fact label={t("localCompile.readLabel")} value={row.sourcesRead.join(", ")} />
          {row.sourcesTruncated.length > 0 ? (
            <Fact
              label={t("localCompile.truncatedLabel")}
              value={row.sourcesTruncated.join(", ")}
            />
          ) : null}
          {row.sourcesUnreadable.length > 0 ? (
            <Fact
              label={t("localCompile.unreadableLabel")}
              value={row.sourcesUnreadable
                .map((entry) =>
                  t("localCompile.unreadableEntry", {
                    path: entry.path,
                    reason: t(`localCompile.reason.${entry.refusal}`),
                  }),
                )
                .join(" · ")}
            />
          ) : null}
        </dl>
      ) : (
        <div className="mt-2 flex flex-col gap-1.5">
          <p className="text-label leading-body text-[color:var(--color-text-primary)] [word-break:keep-all]">
            {t("localCompile.refusedTitle")}
          </p>
          <ul className="flex flex-col gap-1">
            {row.problems.map((problem, index) => (
              <li
                key={`${problem.code}-${index}`}
                className="break-words text-caption leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]"
              >
                {describeWikiProblem(problem, t).sentence}
              </li>
            ))}
          </ul>
          <p className="text-caption leading-body text-[color:var(--color-text-quaternary)] [word-break:keep-all]">
            {t("localCompile.refusedLede")}
          </p>
        </div>
      )}
      {row.ok && row.page !== null ? (
        <div className="mt-3 min-w-0 border-t border-[color:var(--color-divider)] pt-2">
          <Button variant="ghost" data-testid="library-local-compile-review-toggle"
            aria-expanded={reviewOpen} aria-controls={reviewId}
            onClick={() => setReviewOpen((open) => !open)}>
            {t(row.replaces ? 'localCompile.comparePage' : 'localCompile.previewPage')}
          </Button>
          {reviewOpen ? (
            <div id={reviewId} className="mt-2 flex min-w-0 flex-col gap-2">
              {before !== null ? (
                <div data-testid="library-local-compile-version">
                  <SegmentedControl ariaLabel={t('localCompile.version')} value={version} onChange={setVersion}
                    options={[{ value: 'before', label: t('localCompile.before') }, { value: 'after', label: t('localCompile.after') }]} />
                </div>
              ) : null}
              <pre data-testid="library-local-compile-preview" tabIndex={0}
                aria-label={t(version === 'before' && before !== null ? 'localCompile.before' : 'localCompile.after')}
                className="max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-chip bg-[color:var(--color-overlay-1)] p-3 font-mono text-label leading-body text-[color:var(--color-text-secondary)]">
                {version === 'before' && before !== null ? before : row.page}
              </pre>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  if (!value) return null;
  return (
    <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
      <dt className="flex-none font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)] w-[148px]">
        {label}
      </dt>
      <dd className="min-w-0 flex-1 text-caption leading-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
        {value}
      </dd>
    </div>
  );
}
