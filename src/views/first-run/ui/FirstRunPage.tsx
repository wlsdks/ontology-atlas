import { useCallback, useEffect, useRef, useState } from "react";
import { CircleHelp, FolderPlus } from "lucide-react";
import { commandKey } from "@/shared/lib/keyboard/command-key";
import { useFocusIntent } from "@/shared/lib/focus-intent/use-focus-intent";
import { useScreenEscape } from "@/shared/lib/overlays/escape-layers";
import { scrollEdgeMask, useScrollEdges } from "@/shared/lib/overlays/use-scroll-edges";
import { Link } from '@/shared/ui/routing/link';
import { useTranslations } from "use-intl";
import type { LocalFsHandleRecord } from "@/entities/local-fs-handle";
import { useLocalVault, type LocalVaultActions } from "@/entities/vault-session";
import { DoorRecentVaultList, recentVaultRowKey, useForgetFolders } from "@/features/vault-switch";
import { BuildFromCodeConfirmDialog } from "@/features/first-run-starter";
import { AppSettingsMenu } from "@/widgets/app-settings-menu";
import { DEFAULT_FOLDER_NAME, NewFolderSteps, useNewFolder, type NewFolderHolds, type NewFolderPlacedKind } from "@/widgets/new-folder";
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import type { FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import { deniedFolderName } from "@/entities/vault-session";
import { getTauriVaultRootPath } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { blockingSurfaceOpen } from "@/shared/lib/keyboard/use-destination-shortcuts";
import { requestSettingsOpen } from "@/shared/lib/keyboard/surface-requests";
import { useTypingShortcuts } from "@/shared/lib/keyboard/use-typing-shortcut";
import { cn } from "@/shared/lib/cn";
import { controlClass } from '@/shared/ui/control-class';
import { AtlasIcon } from "@/shared/ui/atlas-icon/atlas-icon";
import { BrandMark } from "@/shared/ui/marks/brand-mark";
import { Button, Dialog, IconButton } from '@/shared/ui';
import { ICON_SIZE } from "@/shared/ui/tokens/icon-size";
import { DoorExampleRow } from "./DoorExampleRow";
import { DoorKey } from "./DoorKey";
import { DOOR_STARTERS, DoorStarterCards, type DoorStarter } from "./DoorStarterCards";
import { DoorStage, type DoorPreview } from "./DoorStage";
import { RecentSlotPlaceholder } from "./RecentSlotPlaceholder";
import { StartedWorksLine } from "./StartedWorksLine";


/** A sentence that says why a press failed may land below the foot of a short window. */
const bringIntoView = (line: HTMLElement | null) => line?.scrollIntoView?.({ block: "nearest" });

/** Below the folder records, past a divider: the actions are not records, so they do not wear a record's row. */
const DOOR_ACTIONS = "mt-2 grid justify-items-start gap-3 border-t border-[color:var(--color-divider)] pt-3 [@container_door_(max-height:44rem)]:mt-0 [@container_door_(max-height:44rem)]:border-t-0 [@container_door_(max-height:44rem)]:pt-0";
const BROWSE_BUTTON = "min-w-0 max-w-full";
const SECTION_HEADING = "text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]";

/**
 * The installed app's `/` with no folder open: a pane of commands beside a stage. Open lists the
 * recent folders beside Browse; New is three starters, Code, FDE and Empty: Code opens the
 * system's folder window at once, FDE and Empty open their creation step. The stage draws the active recent
 * folder's last map, the starter being previewed or created, or on a true first run an example
 * map, always captioned as one: a bundled demo would read as the person's own data. With
 * `onOpenExample`, Open also offers the bundled example, first on a true first run and after the
 * known folders otherwise; the session that receives it holds it in memory, read only.
 */
export function FirstRunPage({ onOpenExample }: { onOpenExample?: LocalVaultActions['openExample'] } = {}) {
  const [chooserHelpOpen, setChooserHelpOpen] = useState(false);
  const t = useTranslations("firstRun");
  const tBriefing = useTranslations("gitBriefing");
  const tSwitch = useTranslations("vaultSwitch");
  const vault = useLocalVault("awaitingVaultChoice", "errorCode", "errorMessage", "handle", "recentVaults", "status", "storedVaultRecord");
  const failureSentence = useFailureSentence();
  const flow = useNewFolder();
  const { clearFailure } = flow;

  const paneRef = useRef<HTMLDivElement>(null);
  const edges = useScrollEdges(paneRef);

  const opening = vault.status === "opening" || vault.status === "loading";
  const busy = opening || flow.busy;
  const knownFolders = vault.recentVaults;
  const firstRun = knownFolders.length === 0;
  const storedFolderKey = vault.storedVaultRecord ? recentVaultRowKey(vault.storedVaultRecord) : null;

  const handleOpen = useCallback(async () => {
    clearFailure(null);
    await vault.open();
  }, [vault, clearFailure]);

  /*
   * The row whose map the stage draws, and whether its folder could not be checked (the stage then says so
   * instead of a map). The list names the default once it knows which rows open, and tells what the active
   * row learns later; both name the row they saw active and change nothing once another row is.
   */
  const [active, setActive] = useState<{ key: string | null; unreached: boolean }>({ key: null, unreached: false });
  const activeKey = active.key;
  const activeRecord = knownFolders.find((record) => recentVaultRowKey(record) === activeKey) ?? null;
  /* Each press of a starter plays its picture from the start; pointing at a folder takes the stage back. */
  const [previewing, setPreviewing] = useState<{ starter: DoorStarter; run: number } | null>(null);
  const activate = useCallback((record: LocalFsHandleRecord, reachability: string) => {
    setActive({ key: recentVaultRowKey(record), unreached: reachability === "unknown" });
    setPreviewing(null);
  }, []);
  const activateDefault = useCallback((replacing: string | null, record: LocalFsHandleRecord, reachability: string) => {
    setActive((current) => (current.key === replacing ? { key: recentVaultRowKey(record), unreached: reachability === "unknown" } : current));
  }, []);
  const learnActiveReachability = useCallback((key: string, reachability: string) => {
    const unreached = reachability === "unknown";
    setActive((current) => (current.key === key && current.unreached !== unreached ? { key, unreached } : current));
  }, []);

  /* Removing the last folder turns the door to its first-run face; focus goes to its Browse. */
  const firstRunBrowse = useRef<HTMLButtonElement>(null);
  const browseAfterLastForget = useRef(false);
  useEffect(() => {
    if (!firstRun || !browseAfterLastForget.current) return;
    browseAfterLastForget.current = false;
    firstRunBrowse.current?.focus({ preventScroll: true });
  }, [firstRun]);
  const forgetFolders = useForgetFolders(vault.forgetRecent);
  const forgetFolder = (record: LocalFsHandleRecord) => {
    browseAfterLastForget.current = knownFolders.length === 1;
    void forgetFolders(record).then((outcome) => {
      if (outcome === 'refused') browseAfterLastForget.current = false;
    });
  };

  /* FDE and Empty ask where in place of the pane's commands; Back lands on the card that led there. */
  const [placing, setPlacing] = useState<NewFolderPlacedKind | null>(null);
  const cardRefs = useRef<Partial<Record<DoorStarter, HTMLButtonElement | null>>>({});
  const returnTo = useRef<DoorStarter | null>(null);
  useEffect(() => {
    if (placing !== null || returnTo.current === null) return;
    cardRefs.current[returnTo.current]?.focus({ preventScroll: true });
    returnTo.current = null;
  }, [placing]);
  const focusIntent = useFocusIntent();
  const [rootName, setRootName] = useState("");
  const [folderHolds, setFolderHolds] = useState<NewFolderHolds>("map");
  const start = useCallback((starter: DoorStarter) => {
    setPreviewing((current) => (current?.starter === starter ? current : { starter, run: (current?.run ?? 0) + 1 }));
    if (starter === "code") flow.chooseCode();
    else {
      setRootName(`${DEFAULT_FOLDER_NAME[starter]}/`);
      setFolderHolds("map");
      setPlacing(starter);
    }
  }, [flow]);
  const leavePlacing = () => {
    returnTo.current = placing;
    setPlacing(null);
  };
  /* A cancelled system window or question hands focus back to Code however it was opened, the key 1 included. */
  const codeActive = flow.codeProject.stage !== "idle";
  const wasCodeActive = useRef(false);
  useEffect(() => {
    if (wasCodeActive.current && !codeActive) focusIntent.focus(() => cardRefs.current.code, { preventScroll: true });
    wasCodeActive.current = codeActive;
  }, [codeActive, focusIntent]);
  /* The stage plays the starter being created or asked about. */
  const staged: DoorStarter | null = placing ?? (codeActive ? "code" : null);
  const stagePreview: DoorPreview | null = staged ? { starter: staged, run: previewing?.starter === staged ? previewing.run : 0, rootName, holds: folderHolds } : null;

  /* 1, 2 and 3 press the starters and ⌘O browses, on the door only, never under a dialog. */
  const keysLive = placing === null && !busy && !codeActive;
  const pressKey = (run: () => void) => () => {
    if (!blockingSurfaceOpen()) run();
  };
  useTypingShortcuts([
    ...DOOR_STARTERS.map((starter, index) => ({ combo: { key: String(index + 1) }, onFire: pressKey(() => start(starter)), disabled: !keysLive })),
    { combo: { key: "o", meta: true }, onFire: pressKey(() => void handleOpen()), disabled: !keysLive },
    // The shell answers this beside the rail alone, and no rail stands here yet.
    { combo: { key: ",", meta: true }, inFields: true, onFire: pressKey(() => void requestSettingsOpen()) },
  ]);

  /* Escape leaves a creation step as Back does, from its name field too. */
  useScreenEscape(placing !== null && !busy, () => {
    returnTo.current = placing;
    setPlacing(null);
  });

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
            ? /* A folder whose permission is not recorded: confirm once, not "gone". */
              { sentence: t("errorGrantNeeded"), detail: null }
            : vault.errorCode === "newer-grants"
            ? { sentence: t("errorNewerGrants"), detail: null }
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
    <p ref={bringIntoView} role="alert" data-failure-detail={failure.detail ?? undefined} className={cn(firstRun || placing ? null : "mt-5 shrink-0", "break-keep text-label text-[color:var(--color-status-danger)]")}>
      {failure.sentence}
    </p>
  ) : null;

  const openKey = <DoorKey>{commandKey()}O</DoorKey>;
  const browseLabel = opening && !flow.scaffolding ? t("busy") : tSwitch("choose.openAction");
  const merged = (
    <Link
      to="/$locale/changes/"
      data-testid="first-run-merged"
      className={controlClass({ shape: "link", tone: "default", hoverInk: "strong", className: "gap-2.5 text-label" })}
    >
      <AtlasIcon name="merged" size={16} />
      <span>
        <span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-secondary)]">{tBriefing("title")}</span>
        {" · "}
        {t("mergedBody")}
      </span>
    </Link>
  );

  const newSection = (
    <section aria-labelledby="door-new-heading" className={cn("grid shrink-0 gap-2", !firstRun && "mt-6 [@media(max-height:800px)]:mt-4")}>
      <h2 id="door-new-heading" className={cn(SECTION_HEADING, "flex h-7 items-center")}>{t("newTitle")}</h2>
      <DoorStarterCards
        busy={busy}
        codeChoosing={flow.codeChoosing}
        cardRefs={cardRefs}
        onStart={start}
      />
    </section>
  );

  const exampleRow = onOpenExample ? <DoorExampleRow busy={busy} onOpen={onOpenExample} /> : null;

  const openSection = firstRun ? (
    <section aria-labelledby="door-open-heading" className="flex flex-col gap-1.5">
      <h2 id="door-open-heading" className={cn(SECTION_HEADING, "flex h-7 shrink-0 items-center")}>{t("openShortTitle")}</h2>
      <RecentSlotPlaceholder
        note={t("recentNote")}
        footer={
          <div data-testid="door-actions" className={DOOR_ACTIONS}>
            <Button
              ref={firstRunBrowse}
              variant="outline"
              size="sm"
              data-testid="first-run-open"
              data-door-action="browse"
              onClick={() => void handleOpen()}
              disabled={busy}
              className={BROWSE_BUTTON}
            >
              <FolderPlus size={ICON_SIZE.md} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
              <span className="truncate">{browseLabel}</span>
              {openKey}
            </Button>
            {exampleRow}
          </div>
        }
      />
    </section>
  ) : (
    <section aria-labelledby="door-open-heading" className="contents">
      <DoorRecentVaultList
        records={knownFolders}
        currentKey={storedFolderKey}
        activeKey={activeKey}
        busy={busy}
        heading={
          <>
            <h2 id="door-open-heading" className={SECTION_HEADING}>{t("openShortTitle")}</h2>
            <IconButton label={tSwitch("choose.helpLabel")} size="sm" tone="muted" onClick={() => setChooserHelpOpen(true)}>
              <CircleHelp size={ICON_SIZE.sm} aria-hidden />
            </IconButton>
          </>
        }
        browse={
          <Button
            variant="outline"
            size="sm"
            data-testid="first-run-open"
            data-door-action="browse"
            onClick={() => void handleOpen()}
            disabled={busy}
            className={BROWSE_BUTTON}
          >
            <FolderPlus size={ICON_SIZE.md} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
            <span className="truncate">{opening && !flow.scaffolding ? t("busy") : tSwitch("door.another")}</span>
            {openKey}
          </Button>
        }
        onActiveChange={activate}
        onActiveDefault={activateDefault}
        onActiveReachability={learnActiveReachability}
        onOpen={(record) => void vault.openRecent(record)}
        onForget={forgetFolder}
        tellRemovals={vault.tellRemovals}
        onForgetAll={(records) => void forgetFolders(records)}
        onLocate={() => void handleOpen()}
      />
      {exampleRow ? <div className="mt-3 shrink-0">{exampleRow}</div> : null}
    </section>
  );

  /* Under what scrolls, so nothing passes behind it. A first run has no list, and there it would cover Browse. */
  const isAtRest = firstRun && placing === null;
  const isListed = !firstRun && placing === null;
  const foot = (
    <footer className={cn("shrink-0 pb-6", isAtRest ? "mt-auto pt-8 [@media(max-height:800px)]:pt-4" : "pt-4")}>
      <div className="grid gap-3 border-t border-[color:var(--color-divider)] pt-4">
        {placing ? null : <StartedWorksLine />}
        {placing ? null : merged}
        <p className="flex items-start gap-2 break-keep text-label text-[color:var(--color-text-quaternary)]">
          <span className="mt-px shrink-0"><AtlasIcon name="lock" size={14} /></span>
          {t("trustSentence")}
        </p>
      </div>
    </footer>
  );

  return (
    <main
      id="main"
      tabIndex={-1}
      data-door-step={placing ? "where" : "door"}
      data-door-state={firstRun ? "first-run" : "recent"}
      className="flex min-h-0 flex-1 overflow-hidden bg-[color:var(--door-stage-surface)]"
    >
      <div
        className={cn(
          "flex w-[var(--door-pane-width)] @container/door [container-type:size]! shrink-0 flex-col border-r border-[color:var(--color-divider)] bg-[color:var(--door-pane-surface)] px-10",
          /* The app's shortest window tightens the pane's air, never its type, so three folders and the footer fit. */
          placing ? "pt-10" : "pt-16 [@media(max-height:800px)]:pt-10",
        )}
      >
        <div ref={paneRef} data-testid="door-pane" style={scrollEdgeMask(edges, "2rem")} className="-mx-3 -mt-2 flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain px-3 pt-2">
          <div className="flex h-8 shrink-0 items-center gap-2.5">
            <BrandMark detail="compact" size={28} alt="" />
            <span className="text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">Ontology Atlas</span>
            {/* The rail, which holds Settings elsewhere, waits for a folder. */}
            <span className="ml-auto"><AppSettingsMenu mode="no-folder" triggerVariant="chrome-tile" /></span>
          </div>
          {/* The creation step names itself; the door's promise would push Create off a short window. */}
          {placing ? null : (
            <>
              <h1 className="mt-6 break-keep [@media(max-height:800px)]:mt-4 text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{t("title")}</h1>
              {/* Who has folders has read it: in the shortest window its lines go to the folders. */}
              <p className={cn("mt-1 break-keep text-body text-[color:var(--color-text-tertiary)]", isListed && "[@media(max-height:800px)]:hidden")}>{t("subtitle")}</p>
            </>
          )}

          <div className={isListed ? "contents" : cn("mt-6 flex flex-col gap-6 [@media(max-height:800px)]:mt-4 [@media(max-height:800px)]:gap-5", placing ? "shrink-0" : "flex-1")} aria-busy={busy}>
            {placing ? (
              <NewFolderSteps
                key={placing}
                flow={flow}
                startKind={placing}
                headingLevel={1}
                showPreview={false}
                onExit={leavePlacing}
                onRootNameChange={setRootName}
                onHoldsChange={setFolderHolds}
              />
            ) : firstRun ? (
              <>
                {newSection}
                {openSection}
              </>
            ) : (
              <>
                {openSection}
                {newSection}
              </>
            )}
            {failureLine}
          </div>
          {isAtRest ? foot : null}
        </div>
        {isAtRest ? null : foot}
      </div>

      <div className="flex min-w-0 flex-1">
        <DoorStage firstRun={firstRun} record={firstRun ? null : activeRecord} unreached={active.unreached} preview={stagePreview} />
      </div>

      <BuildFromCodeConfirmDialog build={flow.codeProject} agent={flow.codeAgent} />
      <Dialog open={chooserHelpOpen} onClose={() => setChooserHelpOpen(false)} labelledBy="folder-chooser-help-title" size="sm">
        <h2 id="folder-chooser-help-title" className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{tSwitch('choose.helpLabel')}</h2>
        <div className="mt-4 grid gap-3 text-body-lg text-[color:var(--color-text-secondary)]">
          <p>{tSwitch('choose.bodyDesktop')}</p>
          <p>{tSwitch('choose.releaseValve')}</p>
          <p>{tSwitch('choose.kept')}</p>
          <p>{t('trustLine')}</p>
        </div>
        <div className="mt-6 flex justify-end"><Button variant="outline" onClick={() => setChooserHelpOpen(false)}>{tSwitch('choose.closeHelp')}</Button></div>
      </Dialog>
    </main>
  );
}
