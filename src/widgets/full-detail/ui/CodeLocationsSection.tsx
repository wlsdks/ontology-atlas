import { Check, Clipboard, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { cn } from "@/shared/lib/cn";
import { useCopyFeedback } from "@/shared/lib/clipboard/use-copy-feedback";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import type { ConceptCodeLink } from "@/shared/lib/project-source/concept-code-link";
import { Button, controlClass } from "@/shared/ui";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

interface CodeLocationsSectionProps {
  paths: readonly string[];
  /** The one of `paths` the document's own `path:` names. */
  ownPath: string | null;
  /** The cited file that changed, or left its path, after the document was written. */
  changedEvidence: { path: string; gone: boolean } | null;
  /** Absent where a person cannot link a file to this concept. */
  link: ConceptCodeLink | null;
  headingClass: string;
}

const partOf = (testId: string) => document.querySelector<HTMLElement>(`[data-fulldetail-code-locations] [data-testid="${testId}"]`);
const LINK = "full-detail-code-link";
const UNLINK = "full-detail-code-location-unlink";

/** The concept's code: each file its document names, and the way to name one by hand. */
export function CodeLocationsSection({ paths, ownPath, changedEvidence, link, headingClass }: CodeLocationsSectionProps) {
  const t = useTranslations("fullDetail");
  const tCode = useTranslations("codeReader");
  const intent = useFocusIntent();
  // Each press takes its own button away, and the keyboard goes to the one that comes in its place.
  const linkFile = () => {
    intent.focus(() => (partOf(LINK) ? null : partOf(UNLINK)), { preventScroll: true });
    link?.onPick();
  };
  const unlinkFile = () => {
    intent.focus(() => (partOf(UNLINK) ? null : partOf(LINK)), { preventScroll: true });
    link?.onUnlink?.();
  };
  const offer = link?.isWanted && link.folder !== "reading" ? link : null;
  if (paths.length === 0 && !changedEvidence && !offer) return null;
  const hasOwnRow = link?.onUnlink !== undefined && ownPath !== null && paths.includes(ownPath);
  return (
    <section data-fulldetail-code-locations className="order-first min-w-0 @[44rem]:order-none @[44rem]:col-start-2">
      <h3 className={headingClass}>{t("codeLocations.heading")}</h3>
      {paths.length > 0 ? (
        <ul className="-mx-1.5 mt-1.5 flex flex-col gap-1">
          {paths.map((path) => (
            <CodeLocationRow
              key={path}
              path={path}
              onUnlink={path === ownPath && link?.onUnlink ? unlinkFile : undefined}
              keepsUnlinkRoom={hasOwnRow}
              isBusy={link?.isBusy ?? false}
            />
          ))}
        </ul>
      ) : null}
      {changedEvidence ? (
        <p
          data-testid="full-detail-code-changed"
          className="mt-1.5 flex min-w-0 items-start gap-2 text-label leading-label text-[color:var(--map-panel-text-secondary)]"
        >
          <span className="flex h-[1lh] shrink-0 items-center" aria-hidden>
            <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--color-status-warning)]" />
          </span>
          <span className="min-w-0 break-words">
            {paths.length === 1 && paths[0] === changedEvidence.path
              ? tCode(changedEvidence.gone ? "row.goneHere" : "row.changedHere")
              : tCode(changedEvidence.gone ? "row.gone" : "row.changed", { path: changedEvidence.path })}
          </span>
        </p>
      ) : null}
      {offer ? <LinkOffer link={offer} onPick={linkFile} isFirst={paths.length === 0} /> : null}
    </section>
  );
}

function LinkOffer({ link, onPick, isFirst }: { link: ConceptCodeLink; onPick: () => void; isFirst: boolean }) {
  const t = useTranslations("codeReader");
  const canPick = link.folder === "ready" || link.folder === "uncompared";
  const says = canPick
    ? isFirst ? t(link.folder === "ready" ? "link.why" : "link.whyUncompared") : null
    : t(link.folder === "unread" ? "link.unread" : "link.unconnected");
  const press = canPick ? onPick : link.onConnect;
  const words = canPick
    ? t(link.own === null ? "link.pick" : "link.pickAnother")
    : t(link.folder === "unread" ? "state.chooseAgain" : "state.connect");
  return (
    <>
      {link.refusal ?? says ? (
        <p
          role={link.refusal ? "alert" : undefined}
          data-testid="full-detail-code-link-says"
          className={cn(
            "mt-1.5 break-keep text-body leading-body [overflow-wrap:anywhere]",
            link.refusal ? "text-[color:var(--color-danger-text)]" : "text-[color:var(--map-panel-text-tertiary)]",
          )}
        >
          {link.refusal ?? says}
        </p>
      ) : null}
      {press ? (
        <Button size="sm" variant="outline" className="mt-2" busy={link.isBusy} onClick={press} data-testid={LINK}>
          {words}
        </Button>
      ) : null}
    </>
  );
}

/** The end of a path names its file, so it stays whole and the folders give way to the column's width. */
const PATH_END = 16;
const ROW_PRESS_CLASS = controlClass({
  shape: "icon",
  size: "sm",
  tone: "muted",
  scope: "panel",
  className: "shrink-0 hover:bg-[color:var(--map-panel-row-hover)] hover:text-[color:var(--map-panel-text-secondary)]",
});

function CodeLocationRow({
  path,
  onUnlink,
  keepsUnlinkRoom,
  isBusy,
}: {
  path: string;
  onUnlink?: () => void;
  /** Another row of the list can be unlinked, so Copy stays in one column. */
  keepsUnlinkRoom: boolean;
  isBusy: boolean;
}) {
  const t = useTranslations("fullDetail.codeLocations");
  const tLink = useTranslations("codeReader.link");
  const { state, copy } = useCopyFeedback();
  const copyLabel = t(state === "copied" ? "copied" : "copy");
  return (
    <li
      data-fulldetail-code-location={path}
      className="flex min-h-[32px] w-full items-center gap-2 rounded-chip px-1.5 py-1.5"
    >
      <span title={path} className="flex min-w-0 flex-1 font-mono text-label text-[color:var(--map-panel-text-tertiary)]">
        <span className="min-w-0 truncate">{path.slice(0, -PATH_END)}</span>
        <span className="shrink-0">{path.slice(-PATH_END)}</span>
      </span>
      <span className="flex shrink-0">
        <button
          type="button"
          onClick={() => void copy(path)}
          aria-label={copyLabel}
          title={copyLabel}
          data-testid="full-detail-code-location-copy"
          className={ROW_PRESS_CLASS}
        >
          {state === "copied" ? <Check size={ICON_SIZE.sm} aria-hidden /> : <Clipboard size={ICON_SIZE.sm} aria-hidden />}
        </button>
        {onUnlink ? (
          <button
            type="button"
            onClick={onUnlink}
            disabled={isBusy}
            aria-label={tLink("unlink")}
            title={tLink("unlink")}
            data-testid={UNLINK}
            className={ROW_PRESS_CLASS}
          >
            <X size={ICON_SIZE.sm} aria-hidden />
          </button>
        ) : keepsUnlinkRoom ? (
          <span className="h-6 w-6" aria-hidden />
        ) : null}
      </span>
    </li>
  );
}
