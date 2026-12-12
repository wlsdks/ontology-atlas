import type { ReactNode } from "react";
import type { useTranslations } from "use-intl";
import { motion } from "framer-motion";
import { CloudDownload, FolderOpen, Search } from "lucide-react";

import { cn } from "@/shared/lib/cn";
import { usePrefersReducedMotion } from "@/shared/lib/render-timing/use-prefers-reduced-motion";
import { MOTION, OVERLAY_RISE, OVERLAY_SETTLED } from "@/shared/motion";
import { controlClass } from "@/shared/ui/control-class";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";

import { LibraryConstellation } from "./LibraryConstellation";
import styles from "./library-start-stage.module.css";

import type { FileManager } from "../../model/sources/file-manager";

type LibraryT = ReturnType<typeof useTranslations<"library">>;

/**
 * The empty Library, composed for its pane (`library-start-stage.module.css`): what it is beside
 * what to do once the pane is wide, one column when it is not, centred either way. Found files in this folder lead the
 * actions above the drop area; the folder line names the one place sources live; a code folder's
 * files stay a quiet suggestion below it. This active panel owns h1.
 */
export function LibraryStartStage({
  folderName,
  fileManager,
  agentName,
  agentPending,
  agentNote,
  wikiOnly,
  busy,
  foundShown,
  found,
  dropArea,
  suggestion,
  onFindDocuments,
  onImportFromService,
  onReveal,
  t,
}: {
  /** The folder's name, never its path. */
  folderName: string;
  fileManager: FileManager;
  /** The connected agent's name, or null for the generic words. */
  agentName: string | null;
  /** While the agent check runs the line naming the agent is held, unseen, in its place, so it never swaps words. */
  agentPending: boolean;
  /** The no-agent line, or nothing. */
  agentNote: ReactNode;
  wikiOnly: boolean;
  busy: boolean;
  /** Found documents already name the folder and open the find dialog, so the folder block steps aside. */
  foundShown: boolean;
  found: ReactNode;
  dropArea: ReactNode;
  suggestion: ReactNode;
  onFindDocuments: () => void;
  onImportFromService: () => void;
  onReveal: () => void;
  t: LibraryT;
}) {
  const reduced = usePrefersReducedMotion();
  const fileManagerName = t("start.fileManagerName", { fileManager });
  const quietChip = controlClass({
    shape: "chip",
    size: "md",
    tone: "secondary",
    hoverInk: "strong",
    hoverBorder: "strong",
    className: "gap-1.5",
  });
  return (
    /* Centred, so found documents arriving after the first paint move it: it glides, never jumps. */
    <motion.div layout="position" transition={reduced ? MOTION.fast : MOTION.settle} data-testid="library-start-stage" className={styles.stage}>
      <div className={styles.intro}>
        <header className={styles.stack}>
          <h1 className="text-display leading-display font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">{t("start.title")}</h1>
          <p
            data-testid="library-start-body"
            data-pending={(agentPending && !wikiOnly) || undefined}
            aria-hidden={(agentPending && !wikiOnly) || undefined}
            className={cn(
              "max-w-lg text-balance text-body-lg leading-body-lg text-[color:var(--color-text-secondary)] transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)]",
              agentPending && !wikiOnly && "opacity-0",
            )}
          >
            {wikiOnly
              ? t("start.bodyWikiOnly")
              : t("start.body", { agent: agentName ?? t("start.agentFallback") })}
          </p>
          {agentNote}
        </header>
        <StartArt t={t} />
      </div>
      <div className={styles.actions}>
        {found}
        {dropArea}
        {foundShown ? null : <div data-testid="library-start-where" className={styles.stack}>
          <p className="max-w-[var(--measure-prose)] text-body text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
            {t("start.where", { folder: folderName, fileManagerName })}
          </p>
          <div className={styles.row}>
            <button type="button" onClick={onReveal} data-testid="library-start-reveal" className={quietChip}>
              <FolderOpen size={ICON_SIZE.sm} aria-hidden />
              {t("start.reveal", { fileManager })}
            </button>
            <button
              type="button"
              onClick={(event) => {
                event.currentTarget.focus({ preventScroll: true });
                onFindDocuments();
              }}
              disabled={busy}
              data-testid="library-start-find-documents"
              className={quietChip}
            >
              <Search size={ICON_SIZE.sm} aria-hidden />
              {t("sources.find")}
            </button>
          </div>
        </div>}
        {suggestion}
        <footer className={cn(styles.stack, "border-t border-[color:var(--color-divider)] pt-3")}>
          <button
            type="button"
            onClick={(event) => {
              event.currentTarget.focus({ preventScroll: true });
              onImportFromService();
            }}
            disabled={busy}
            data-testid="library-start-import"
            title={t("sources.importTooltip")}
            className={controlClass({ shape: "link", tone: "accent", hoverInk: "strong", className: "gap-1.5" })}
          >
            <CloudDownload size={ICON_SIZE.sm} aria-hidden />
            {t("sources.import")}
          </button>
          <p data-testid="library-start-privacy" className="max-w-[var(--measure-prose)] text-balance text-label text-[color:var(--color-text-tertiary)]">{t("start.privacy")}</p>
        </footer>
      </div>
    </motion.div>
  );
}

/** The anonymous object on its lit dot plate; the 3D scene fades in once the stage has settled. */
function StartArt({ t }: { t: LibraryT }) {
  const reduced = usePrefersReducedMotion();
  return (
    <motion.div
      aria-hidden
      data-testid="library-start-art"
      className={cn("relative", styles.art)}
      initial={reduced ? false : OVERLAY_RISE}
      animate={OVERLAY_SETTLED}
      transition={reduced ? MOTION.fast : MOTION.expressive}
    >
      <div className="pointer-events-none absolute -inset-x-24 -inset-y-10 bg-[radial-gradient(var(--color-overlay-3)_1px,transparent_1px)] [background-size:16px_16px] [mask-image:radial-gradient(closest-side,black,transparent)]" />
      <div className="pointer-events-none absolute -inset-x-12 -inset-y-6 bg-[radial-gradient(closest-side,var(--color-indigo-a24),transparent)] opacity-60" />
      <div className="relative aspect-square w-full [mask-image:radial-gradient(closest-side,black_62%,transparent)]">
        <motion.div
          className="absolute inset-0"
          initial={reduced ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={reduced ? MOTION.fast : { ...MOTION.expressive, delay: MOTION.slow.duration }}
        >
          <LibraryConstellation />
        </motion.div>
      </div>
      <div className="relative mt-1 flex items-center justify-center gap-5 text-label text-[color:var(--color-text-tertiary)]">
        <span className="flex items-center gap-2"><span className="size-2 rotate-12 bg-[color:var(--color-text-secondary)]" />{t("kindSourcesTitle")}</span>
        <span className="flex items-center gap-2"><span className="size-2 rounded-full bg-[color:var(--color-indigo-accent)]" />{t("kindWikiTitle")}</span>
      </div>
    </motion.div>
  );
}
