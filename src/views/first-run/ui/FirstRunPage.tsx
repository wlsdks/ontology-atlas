import { useCallback, useEffect, useRef, useState } from "react";
import { CircleHelp, FolderOpen, FolderPlus } from "lucide-react";
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { Link } from '@/shared/ui/routing/link';
import { useTranslations } from "use-intl";
import { useLocalVault } from "@/entities/vault-session";
import { RecentVaultList, recentVaultRowKey } from "@/features/vault-switch";
import { BuildFromCodeConfirmDialog } from "@/features/first-run-starter";
import { DoorCard, NewFolderSteps, useNewFolder } from "@/widgets/new-folder";
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import type { FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import { deniedFolderName } from "@/entities/vault-session";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { controlClass } from '@/shared/ui/control-class';
import { FirstRunFolderActions } from "./FirstRunFolderActions";
import { Chip } from '@/shared/ui/controls/controls';
import { Button, Dialog, IconButton } from '@/shared/ui';
import { BrandPortrait } from '@/shared/ui/marks/moru/brand-portrait';
import styles from './first-run-chooser.module.css';

type DoorStep = "home" | "new" | "open";

/**
 * The installed app's `/` with no vault: New or Open. New asks the kind (Code, FDE, Empty) and,
 * for FDE and Empty, where; Open lists the recent folders beside Browse. No bundled demo here, or
 * it reads as the person's data before their project restores; the website keeps the demo.
 */
export function FirstRunPage() {
  const [chooserHelpOpen, setChooserHelpOpen] = useState(false);
  const moru = useTranslations('moru');
  const t = useTranslations("firstRun");
  const tBriefing = useTranslations("gitBriefing");
  const tSwitch = useTranslations("vaultSwitch");
  const vault = useLocalVault("awaitingVaultChoice", "errorCode", "errorMessage", "handle", "recentVaults", "status", "storedVaultRecord");
  const failureSentence = useFailureSentence();
  const flow = useNewFolder();
  const { clearFailure } = flow;

  const opening = vault.status === "opening" || vault.status === "loading";
  const busy = opening || flow.busy;

  const handleOpen = useCallback(async () => {
    clearFailure(null);
    await vault.open();
  }, [vault, clearFailure]);

  /* A launch that finds several folders asks which one, so it starts on Open. */
  const [chosenStep, setChosenStep] = useState<DoorStep | null>(null);
  const step: DoorStep = chosenStep ?? (vault.awaitingVaultChoice ? "open" : "home");
  const newFrom = useRef<DoorStep>("home");
  const knownFolders = vault.recentVaults;
  const storedFolderKey = vault.storedVaultRecord
    ? recentVaultRowKey(vault.storedVaultRecord)
    : null;

  /* Back lands on the control that left; entering Open moves focus into its step. */
  const newCard = useRef<HTMLButtonElement>(null);
  const openCard = useRef<HTMLButtonElement>(null);
  const newFromOpen = useRef<HTMLButtonElement>(null);
  const openStep = useRef<HTMLElement>(null);
  /* A getter, because the control to focus is drawn only by the step being entered. */
  const returnTo = useRef<(() => HTMLElement | null) | null>(null);
  useEffect(() => {
    const target = returnTo.current?.();
    returnTo.current = null;
    target?.focus({ preventScroll: true });
  }, [step]);
  const go = useCallback((next: DoorStep, focus?: () => HTMLElement | null) => {
    returnTo.current = focus ?? null;
    setChosenStep(next);
  }, []);
  const startNew = (from: DoorStep) => {
    newFrom.current = from;
    go("new");
  };
  const leaveNew = () => {
    const back = newFrom.current;
    go(back, () => (back === "open" ? newFromOpen.current : newCard.current));
  };
  /* With no folder known there is no list to show, so Open is the picker. */
  const pressOpen = () => {
    if (knownFolders.length === 0) void handleOpen();
    else go("open", () => openStep.current);
  };

  /*
   * Hooks hand over codes, never thrown English. Only `sentence` renders; `detail` reaches only
   * the data-failure-detail attribute.
   */
  const failure: FailureCopy | null =
    flow.failure !== null
      ? flow.failure
      : vault.status === "error"
        ? // Rejections, a missing folder and an OS refusal are not fixed by a retry.
          vault.errorCode === "root-rejected"
          ? { sentence: t("errorRootRejected"), detail: null }
          : vault.errorCode === "grant-needed"
            ? /* A folder not yet re-granted since the access-scope update: confirm once, not "gone". */
              { sentence: t("errorGrantNeeded"), detail: null }
            : vault.errorCode === "path-missing"
            ? { sentence: t("errorPathMissing"), detail: null }
            : /* The errno never names the System Settings checkbox, so the sentence does. */
              vault.errorCode === "permission-denied"
              ? {
                  sentence: t("errorPermissionDenied", {
                    folder:
                      deniedFolderName(
                        vault.handle ? getTauriVaultRootPath(vault.handle) ?? null : null,
                      ) ?? t("errorPermissionDeniedThisFolder"),
                  }),
                  detail: vault.errorMessage,
                }
              : /* `access-failed` carries a raw cause string, so it goes through the same lookup, never onto the screen. */
                failureSentence(vault.errorMessage, t("errorFallback"))
        : null;

  const failureLine = failure ? (
    <p
      role="alert"
      data-failure-detail={failure.detail ?? undefined}
      className="break-keep text-center text-label text-[color:var(--color-status-danger)]"
    >
      {failure.sentence}
    </p>
  ) : null;

  const brand = (
    <span className="text-body font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">
      Ontology Atlas
    </span>
  );
  const portrait = <BrandPortrait expression="welcome" busy={busy} labels={{ pause: moru('pause'), resume: moru('resume'), still: moru('still'), interact: moru('interact') }} />;

  if (step === "open") {
    return (
      <main
        id="main"
        tabIndex={-1}
        data-folder-chooser="fixed"
        data-door-step="open"
        className={`flex min-h-0 flex-1 justify-center bg-[color:var(--color-canvas)] px-6 ${styles.chooser} overflow-hidden pt-6 pb-[calc(var(--topology-mobile-bottom-tab-reserve)+1.5rem)] lg:pb-6`}
      >
        <section
          ref={openStep}
          tabIndex={-1}
          aria-labelledby="first-run-open-heading"
          className={`${styles.frame} architecture-result-arrive flex min-h-0 w-full max-w-3xl flex-col gap-5 focus:outline-none`}
        >
          <header className="grid shrink-0 justify-items-start gap-3 text-left">
            <div className={`${styles.identity} grid w-full gap-1`}>
              {brand}
              {portrait}
            </div>
            <Chip tone="muted" onClick={() => go("home", () => openCard.current ?? newCard.current)} disabled={busy} data-testid="first-run-open-back">
              {tSwitch("new.back")}
            </Chip>
            <div className="grid gap-1.5">
              <div className={`${styles.titleRow} flex items-center justify-start gap-3`}>
                <h1 id="first-run-open-heading" className={`${styles.title} min-w-0 break-keep text-hero font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]`}>
                  {t("openTitle")}
                </h1>
                <div className={styles.help}>
                  <IconButton label={tSwitch('choose.helpLabel')} size="lg" className="atlas-touch-floor atlas-touch-floor-wide" onClick={() => setChooserHelpOpen(true)}>
                    <CircleHelp size={ICON_SIZE.md} aria-hidden />
                  </IconButton>
                </div>
              </div>
              <p className={`${styles.description} break-keep text-body-lg text-[color:var(--color-text-tertiary)]`}>
                {tSwitch("choose.bodyDesktop")}
              </p>
            </div>
          </header>

          <section className={`${styles.listRegion} grid min-h-0 shrink grid-rows-[auto_minmax(0,1fr)_auto] gap-2`} aria-labelledby="known-folders-heading">
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3">
              <p
                id="known-folders-heading"
                className="px-1 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]"
              >
                {tSwitch("choose.listTitle")}
              </p>
              <FirstRunFolderActions newRef={newFromOpen} busy={busy} opening={opening} onOpen={() => void handleOpen()} onNew={() => startNew("open")} />
            </div>
            <RecentVaultList
              records={knownFolders}
              currentKey={storedFolderKey}
              busy={busy}
              emphasis
              scroll="viewport"
              onOpen={(record) => void vault.openRecent(record)}
              onForget={(record) => void vault.forgetRecent(record)}
              onForgetAll={(records) => void vault.forgetRecent(records)}
              onLocate={() => void handleOpen()}
              footnote={vault.awaitingVaultChoice ? (
                <p className={`${styles.release} px-1 text-label text-[color:var(--color-text-tertiary)]`}>
                  {tSwitch("choose.releaseValve")}
                </p>
              ) : null}
            />
          </section>
          {failureLine}
        </section>
        <Dialog open={chooserHelpOpen} onClose={() => setChooserHelpOpen(false)} labelledBy="folder-chooser-help-title" size="sm">
          <h2 id="folder-chooser-help-title" className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{tSwitch('choose.helpLabel')}</h2>
          <div className="mt-4 grid gap-3 text-body-lg text-[color:var(--color-text-secondary)]">
            <p>{tSwitch('choose.bodyDesktop')}</p>
            <p>{tSwitch('choose.releaseValve')}</p>
            <p>{t('trustLine')}</p>
          </div>
          <div className="mt-6 flex justify-end"><Button variant="outline" className="atlas-touch-floor atlas-touch-floor-wide" onClick={() => setChooserHelpOpen(false)}>{tSwitch('choose.closeHelp')}</Button></div>
        </Dialog>
      </main>
    );
  }

  return (
    <main
      id="main"
      tabIndex={-1}
      data-door-step={step}
      className={`flex min-h-0 flex-1 justify-center bg-[color:var(--color-canvas)] px-6 ${styles.start} overflow-hidden`}
    >
      <div className={styles.startScroll}>
        {step === "new" ? (
          <section className={styles.stepFrame}>
            <NewFolderSteps flow={flow} headingLevel={1} onExit={leaveNew} />
            {failureLine}
          </section>
        ) : (
          <section className={styles.startFrame}>
            <header className={`grid shrink-0 gap-3 ${styles.startIntro} justify-items-center text-center`}>
              <div className={`${styles.identity} grid w-full justify-items-center gap-1`}>
                {brand}
                {portrait}
              </div>
              <div className="grid gap-1.5">
                <p className="font-mono text-label uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                  {t("eyebrow")}
                </p>
                <div className={`${styles.titleRow} flex items-center justify-center gap-3`}>
                  <h1 className={`${styles.title} min-w-0 break-keep text-display font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]`}>
                    {t("title")}
                  </h1>
                </div>
                <p className={`${styles.description} mx-auto max-w-[440px] break-keep text-body-lg text-[color:var(--color-text-tertiary)]`}>
                  {t("subtitle")}
                </p>
              </div>
            </header>

            <div className={styles.startBody}>
              {/* Equal-height cards (Don'ts, content-decided card height). New leads until a folder is known. */}
              <div className={`${styles.startDoors} grid auto-rows-fr gap-2`} aria-busy={busy}>
                <DoorCard
                  ref={newCard}
                  Icon={FolderPlus}
                  title={t("newTitle")}
                  body={t("newBody")}
                  lead={knownFolders.length === 0}
                  testId="first-run-new"
                  disabled={busy}
                  onClick={() => startNew("home")}
                />
                <DoorCard
                  ref={openCard}
                  Icon={FolderOpen}
                  title={opening && !flow.scaffolding ? t("busy") : t("openShortTitle")}
                  body={t("openBody")}
                  lead={knownFolders.length > 0}
                  /* With no folder known this card is the picker itself, so it carries Browse's id. */
                  testId={knownFolders.length === 0 ? "first-run-open" : "first-run-open-step"}
                  disabled={busy}
                  onClick={pressOpen}
                />
              </div>
              {failureLine}
            </div>

            <Link
              to="/$locale/changes/"
              data-testid="first-run-merged"
              className={controlClass({ shape: "link", tone: "default", hoverInk: "strong", className: `${styles.startAside} flex-wrap justify-center gap-x-1.5 text-body` })}
            >
              <span className="font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">{tBriefing("title")}</span>
              <span aria-hidden>·</span>
              <span>{t("mergedBody")}</span>
            </Link>
          </section>
        )}
      </div>
      <BuildFromCodeConfirmDialog build={flow.codeProject} />
    </main>
  );
}
