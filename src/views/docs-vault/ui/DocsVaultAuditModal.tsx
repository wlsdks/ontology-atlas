import { badgeClass } from "@/shared/ui/badge-class";
import type { useTranslations } from "use-intl";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { Clipboard, GitCompareArrows, HardDrive, Network, TriangleAlert } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { EXIT_TRANSITION, MOTION, useExitLockout } from "@/shared/motion";
import { Link } from '@/shared/ui/routing/link';
import { useDialogFocusTrap } from "@/shared/lib/overlays/use-dialog-focus-trap";
import { CloseButton, controlClass } from "@/shared/ui";
import type { VaultManifest } from "@/entities/docs-vault";
import type { ProblemCounts } from "@/shared/lib/open-vault/validation-protocol";
import type { SkillParityModel, SkillParityRow } from "../lib/agent-files/skill-parity";
import { walkNoticeLines } from "../lib/vault-walk/walk-notice";
import type { AppAddress } from '@/shared/lib/navigation/app-address';

export interface DocsVaultAuditModalProps {
  skillParity?: SkillParityModel | null;
  onCopySkillParityHandoff?: (rows: SkillParityRow[]) => void;
  open: boolean;
  manifest: VaultManifest;
  /** The concepts and relations the map draws. */
  conceptCount: number;
  relationCount: number;
  /** Documents whose kind the map does not draw. */
  offMapCount: number;
  /** `null` until Rust answers. */
  problems: ProblemCounts | null;
  documentAddress: (slug: string) => AppAddress;
  onClose: () => void;
  t: ReturnType<typeof useTranslations<"docsVault">>;
  tSkillParity: ReturnType<typeof useTranslations<"skillParity">>;
}

/** What the app reads from the open folder, and the documents a person has to correct. Open state is not persisted. */
export function DocsVaultAuditModal({
  skillParity = null,
  onCopySkillParityHandoff,
  open,
  manifest,
  conceptCount,
  relationCount,
  offMapCount,
  problems,
  documentAddress,
  onClose,
  tSkillParity,
  t,
}: DocsVaultAuditModalProps) {
  const dialogRef = useDialogFocusTrap<HTMLDivElement>({ open, onEscape: onClose, initialFocus: "first" });
  const { ref: scrimLockoutRef, onAnimationStart: scrimLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();

  // Inline framer sits outside the global reduced-motion layer, so it branches here.
  const reducedMotion = useReducedMotion();

  const cells = [
    {
      key: "files",
      icon: HardDrive,
      label: t("sourceContract.filesLabel"),
      value: t("sourceContract.filesValue", { count: manifest.docs.length }),
      // A limited or skipped walk is said beside the document count, or the count reads as complete.
      body: [t("sourceContract.filesBody"), ...walkNoticeLines(manifest, t)].join(" "),
    },
    {
      key: "graph",
      icon: Network,
      label: t("sourceContract.graphLabel"),
      value: t("sourceContract.graphValue", { nodes: conceptCount, edges: relationCount }),
      body: [t("sourceContract.graphBody"), ...(offMapCount > 0 ? [t("sourceContract.graphLeftOut", { count: offMapCount })] : [])].join(" "),
    },
  ] as const;

  /**
   * Skill copies live here, not in the sidebar: they are checked a few times a month, and a
   * sidebar slot pushes the vault tree down.
   */
  const skillParityRows = skillParity?.rows ?? [];
  const disagreeing = skillParityRows.filter((row) => row.verdict !== "agreed");

  return (
    <AnimatePresence>
      {open ? (
        <motion.div
          key="docs-audit-modal"
          ref={scrimLockoutRef}
          onAnimationStart={scrimLockoutOnAnimationStart}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: EXIT_TRANSITION }}
          transition={reducedMotion ? MOTION.fast : MOTION.base}
          className="fixed inset-0 z-50 flex justify-center px-4"
          style={{ paddingTop: "max(96px, 18vh)" }}
          onClick={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          {/* The scrim takes no clicks, or the parent's `event.target === event.currentTarget`
             outside-click check never matches. */}
          <div
            className="pointer-events-none fixed inset-0 -z-10 bg-[color:var(--docs-scrim)]"
            aria-hidden
          />
          <div
            id="docs-source-contract"
            ref={dialogRef}
            // eslint-disable-next-line no-restricted-syntax -- a hand-built modal not yet moved to Dialog
            role="dialog"
            aria-modal="true"
            aria-labelledby="docs-audit-modal-title"
            aria-describedby="docs-audit-modal-subtitle"
            style={{ width: "var(--docs-audit-modal-width)" }}
            className="h-fit max-h-[calc(100dvh-2*max(96px,18vh))] max-w-full overflow-auto rounded-[var(--chrome-radius)] border border-[color:var(--color-border-soft)] bg-[color:var(--color-elevated)] shadow-[var(--chrome-shadow)]"
          >
            <div className="flex items-start gap-3 px-4 py-3.5">
              <span className="flex h-7 w-7 flex-none items-center justify-center rounded-[var(--chrome-radius-inner)] bg-[color:var(--chrome-active-surface)] text-[color:var(--color-indigo-pale-a90)]">
                <HardDrive size={ICON_SIZE.md} aria-hidden />
              </span>
              <div className="min-w-0 flex-1">
                <p
                  id="docs-audit-modal-title"
                  className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]"
                >
                  {t("header.contractToggleLabel")}
                </p>
                <p
                  id="docs-audit-modal-subtitle"
                  className="mt-0.5 text-body text-[color:var(--color-text-tertiary)]"
                >
                  {t("sourceContract.modalSubtitle")}
                </p>
              </div>
              <CloseButton
                label={t("header.contractToggleHide")}
                onClick={onClose}
                title={t("sourceContract.closeTitle")}
                className="flex-none"
              />
            </div>

            {problems && problems.documentsWithErrors > 0 ? (
              <div
                data-testid="docs-audit-problems"
                className="grid items-start gap-3 border-t border-[color:var(--color-divider)] px-4 py-3.5 grid-cols-[36px_1fr]"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-[var(--chrome-radius-inner)] border border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a12)] text-[color:var(--color-amber-source-a90)]">
                  <TriangleAlert size={ICON_SIZE.md} aria-hidden />
                </span>
                <div className="min-w-0">
                  <span className="text-label text-[color:var(--color-text-tertiary)]">
                    {t("sourceContract.problemsLabel")}
                  </span>
                  <p className="mt-0.5 truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
                    {t("sourceContract.problemsValue", { count: problems.documentsWithErrors })}
                  </p>
                  <p className="mt-0.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
                    {t("sourceContract.problemsBody")}
                  </p>
                  <ul className="mt-1.5 flex flex-col gap-1">
                    {problems.withErrors.map(({ slug, title }) => (
                      <li key={slug} className="min-w-0">
                        <Link
                          {...documentAddress(slug)}
                          // Else the router puts the list back where it stood before the document opened.
                          resetScroll={false}
                          onClick={onClose}
                          className={controlClass({ shape: "link", tone: "secondary", className: "max-w-full text-label" })}
                        >
                          {title ? <span className="truncate">{title}</span> : null}
                          <span className="truncate font-mono text-[color:var(--color-text-tertiary)]">{slug}.md</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                  {problems.withErrors.length < problems.documentsWithErrors ? (
                    <p className="mt-1 text-label leading-label text-[color:var(--color-text-tertiary)]">
                      {t("sourceContract.problemsMore", { shown: problems.withErrors.length, count: problems.documentsWithErrors })}
                    </p>
                  ) : null}
                </div>
              </div>
            ) : null}
            {cells.map(({ key, icon: Icon, label, value, body }) => (
              <div key={key} className="grid grid-cols-[36px_1fr] items-start gap-3 border-t border-[color:var(--color-divider)] px-4 py-3.5">
                <span className="flex h-8 w-8 items-center justify-center rounded-[var(--chrome-radius-inner)] border border-[color:var(--color-indigo-line-a20)] bg-[color:var(--color-indigo-a06)] text-[color:var(--color-indigo-pale-a90)]">
                  <Icon size={ICON_SIZE.md} aria-hidden />
                </span>
                <div className="min-w-0">
                  <span className="text-label text-[color:var(--color-text-tertiary)]">{label}</span>
                  <p className="mt-0.5 text-body font-[var(--font-weight-emphasis)] tabular-nums text-[color:var(--color-text-primary)]">{value}</p>
                  <p className="mt-0.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{body}</p>
                </div>
              </div>
            ))}

            {skillParityRows.length > 0 ? (
              <div
                data-testid="docs-audit-skill-parity"
                className="grid items-start gap-3 border-t border-[color:var(--color-divider)] px-4 py-3.5 grid-cols-[36px_1fr_auto]"
              >
                <span className="flex h-8 w-8 items-center justify-center rounded-[var(--chrome-radius-inner)] border border-[color:var(--color-indigo-line-a20)] bg-[color:var(--color-indigo-a06)] text-[color:var(--color-indigo-pale-a90)]">
                  <GitCompareArrows size={ICON_SIZE.md} aria-hidden />
                </span>
                <div className="min-w-0">
                  <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-indigo-pale-a82)]">
                      {tSkillParity("header")}
                    </span>
                    <span className={badgeClass({ shape: "micro", className: "border border-[color:var(--color-indigo-line-a20)] bg-[color:var(--color-indigo-a06)] font-mono uppercase tracking-[var(--tracking-caps-08)] text-[color:var(--color-text-quaternary)]" })}>
                      {tSkillParity("chip")}
                    </span>
                  </div>
                  <p
                    data-testid="docs-audit-skill-parity-value"
                    className="mt-0.5 truncate text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]"
                  >
                    {disagreeing.length > 0
                      ? tSkillParity("valueDisagreeing", {
                          total: skillParityRows.length,
                          count: disagreeing.length,
                        })
                      : tSkillParity("valueAgreed", { total: skillParityRows.length })}
                  </p>
                  <p className="mt-0.5 text-label leading-label text-[color:var(--color-text-tertiary)]">
                    {tSkillParity("body")}
                  </p>
                  {disagreeing.length > 0 ? (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {disagreeing.map((row) => (
                        <span key={row.name}
                          data-testid={`docs-audit-skill-parity-${row.name}`}
                          data-verdict={row.verdict}
                          // `--color-amber-source-*` is the warning ramp (globals.css); the quarantined one is `--color-amber-docs-*`.
                          className={badgeClass({ shape: "micro", className: "border border-[color:var(--color-amber-source-a35)] bg-[color:var(--color-amber-source-a12)] font-mono text-[color:var(--color-amber-source-a90)]" })}
                        >
                          {row.name}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </div>
                <div className="flex min-w-0 flex-wrap gap-1.5 col-span-1 ml-0 flex-col items-end">
                  {disagreeing.length > 0 && onCopySkillParityHandoff ? (
                    <button
                      type="button"
                      data-testid="docs-audit-skill-parity-copy"
                      onClick={() => onCopySkillParityHandoff(disagreeing)}
                      className={controlClass({
                          shape: "chip",
                          size: "sm",
                          className:
                            "min-w-0 gap-1 font-mono uppercase tracking-[var(--tracking-caps-08)] hover:border-[color:var(--color-indigo-line-a40)] hover:text-[color:var(--color-text-primary)]",
                        })}
                    >
                      <Clipboard size={ICON_SIZE.sm} aria-hidden />
                      <span className="truncate">{tSkillParity("copyHandoff")}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
