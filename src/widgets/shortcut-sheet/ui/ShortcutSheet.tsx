import { type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useTranslations } from "use-intl";
import { useDestinationsOnThisSystem } from "@/shared/lib/navigation/use-destinations-on-this-system";
import { isApplePlatform, keyName } from "@/shared/lib/keyboard/command-key";
import {
  DESTINATION_IDS,
  DESTINATION_KEY,
  NAV_LEADER_KEY,
  destinationsForVaultShape,
  EXAMPLE_DESTINATIONS,
  FOLDER_OPTIONAL_DESTINATIONS,
  type RailDestinationId,
} from "@/shared/config/destinations";
import { useEscapeLayer } from "@/shared/lib/overlays/escape-layers";
import { contentsOfFolder } from "@/shared/lib/vault-folder/folder-contents";
import { isTauriVaultRuntime } from "@/shared/lib/vault-folder/native-vault/tauri-vault-runtime";
import { useLocalVaultState } from "@/entities/vault-session";
import { useDestinationsHere } from "@/features/mac-hand";
import { CloseButton } from "@/shared/ui/controls/close-button";
import {
  EXIT_TRANSITION,
  MOTION,
  OVERLAY_SPRING_REDUCED,
  SHEET_RISE,
  SHEET_RISE_REDUCED,
  SHEET_SETTLED,
  useExitLockout,
} from '@/shared/motion';
import { mergeRefs } from "@/shared/lib/merge-refs";
import { useBodyScrollLock } from "@/shared/lib/overlays/use-body-scroll-lock";
import { useCommittedAddress, useCommittedSearchText } from '@/shared/lib/navigation/use-committed-address';
import { stripLocalePrefix } from '@/shared/lib/navigation/nav-destination';
import { cn } from "@/shared/lib/cn";
import { controlClass } from "@/shared/ui/control-class";
import type searchWords from "@/messages/en/searchWidgets.json";
import {
  SHORTCUT_SCOPES,
  sectionVisible,
  sectionVisibleForCurrent,
  surfaceForPathname,
  type ShortcutScope,
  type ShortcutSurface,
} from "../lib/shortcut-scope";

interface Props {
  open: boolean;
  onClose: () => void;
  /**
   * Selector for the control to hand the keyboard back to; the opening button usually unmounts as
   * the sheet rises, so a name survives where a reference would not. Omitted, focus falls back to
   * the start of the content.
   */
  returnFocusSelector?: string;
  /** The lines the open map draws, each beside its own sample; absent where the view draws none. */
  mapLines?: ReactNode;
}

type ShortcutKey = string | { i18nKey: string };

interface ShortcutRow {
  keys: ShortcutKey[];
  /** Where the other systems use another key, not the same one under its other name. */
  keysElsewhere?: ShortcutKey[];
  labelKey: string;
  /** The destination the row goes to: listed only while the open folder's rail shows it. */
  destination?: RailDestinationId;
  /** The catalogue `labelKey` is read from when the row's words belong to the surface it opens. */
  labelIn?: "topology.workarounds";
  /** A key only the installed app answers: the website's sheet leaves it out. */
  appOnly?: boolean;
}

interface ShortcutSection {
  titleKey: string;
  surface: ShortcutSurface;
  /**
   * CSS selector for the control these keys drive; the current-screen tab drops a section whose
   * control is not on screen. The All tab still lists it.
   */
  requiresOnScreen?: string;
  rows: ShortcutRow[];
}

const k = (i18nKey: string): ShortcutKey => ({ i18nKey });

/** Whether this is the installed app never changes while the page lives. */
const subscribeToRuntime = () => () => undefined;

function sectionsOnScreen(): readonly string[] {
  if (typeof document === "undefined") return [];
  const needed = new Set(
    SECTIONS.map((section) => section.requiresOnScreen).filter((selector): selector is string => selector !== undefined),
  );
  return [...needed].filter((selector) => document.querySelector(selector) !== null);
}

const FOCUSABLE_SELECTOR =
  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

/**
 * Glossary terms shown under the shortcut list rather than on a new surface: ontology first, then
 * the map's kind order.
 */
// `nodeNumber` explains once why the map's engraved count differs from the total concept count:
// they count different scopes.
const GLOSSARY_TERMS = [
  "ontology",
  "domain",
  "capability",
  "element",
  "evidence",
  "nodeNumber",
] as const;

/** Typed by the catalogue, so a destination without its sentence does not compile. */
const goToKey = (id: RailDestinationId): keyof (typeof searchWords)["shortcuts"]["rows"] => `goTo_${id}`;

/**
 * Navigation rows generated from `DESTINATION_KEY`, so the sheet cannot advertise keys that do not
 * exist.
 */
const DESTINATION_ROWS: ShortcutRow[] = DESTINATION_IDS.map((id) => ({
  keys: [NAV_LEADER_KEY.toUpperCase(), DESTINATION_KEY[id].toUpperCase()],
  labelKey: goToKey(id),
  destination: id,
}));

const SECTIONS: ShortcutSection[] = [
  {
    /*
     * Every row here works on every screen that opens this sheet: Cmd+K is one row (Shift
     * accepted), `D` lives in the map section, and the shell answers Cmd+K and `?` elsewhere
     * (`shared/lib/keyboard/shell-key-claims.ts`).
     */
    titleKey: "navigation",
    surface: "global",
    rows: [
      ...DESTINATION_ROWS,
      { keys: ["⌘", "K"], labelKey: "openSearchPalette" },
      { keys: ["⌘", "O"], labelKey: "switchFolder", appOnly: true },
      { keys: ["⌘", "N"], keysElsewhere: ["⌘", "⇧", "N"], labelKey: "newWorktree", appOnly: true },
      { keys: ["⌘", ","], labelKey: "openSettings" },
      { keys: ["?"], labelKey: "showShortcuts" },
      { keys: ["Esc"], labelKey: "stepCloseOverlays" },
    ],
  },
  {
    // Lists only what the canvas implements (`use-topology-loop.ts`,
    // `topology-pointer-handlers.ts`): click, drag, wheel zoom and right-click menu. Cmd+K and
    // Escape belong to the Navigation section; `D` is here because only the map binds it.
    titleKey: "topology",
    surface: "topology",
    rows: [
      /*
       * Arrow-key walking, taught here because this sheet is the only keyboard teacher
       * (`tests/e2e/map/map-keyboard-walk.spec.ts`).
       */
      { keys: ["↑", "↓", "←", "→"], labelKey: "walkNeighbors" },
      { keys: [k("click")], labelKey: "clickSelect" },
      { keys: ["↵"], labelKey: "enterZoom" },
      { keys: [k("drag")], labelKey: "dragPan" },
      { keys: [k("scroll")], labelKey: "wheelZoom" },
      { keys: ["+", "−"], labelKey: "keyZoom" },
      { keys: ["0"], labelKey: "keyFit" },
      { keys: [k("rightClick")], labelKey: "rightClickContext" },
      { keys: ["⌘", "J"], labelKey: "toggleTalk", appOnly: true },
      { keys: ["D"], labelKey: "toggleDocsDrawer" },
      { keys: ["N"], labelKey: "addConcept" },
      { keys: ["W"], labelKey: "shortcut", labelIn: "topology.workarounds", appOnly: true },
      { keys: ["⌘", "Z"], labelKey: "undoHandChange" },
    ],
  },
  {
    titleKey: "work",
    surface: "work",
    requiresOnScreen: "[data-work-screen]",
    rows: [
      { keys: ["⌘", "B"], keysElsewhere: ["⌘", "⇧", "B"], labelKey: "toggleTaskList", appOnly: true },
      { keys: ["⌥", "⌘", "B"], keysElsewhere: ["⌘", "⇧", "⌥", "B"], labelKey: "toggleTaskResult", appOnly: true },
      { keys: ["←", "→"], labelKey: "stepChangedFiles", appOnly: true },
      { keys: ["Esc"], labelKey: "closeChangedFile", appOnly: true },
    ],
  },
  {
    titleKey: "git",
    surface: "git",
    requiresOnScreen: '[data-testid="git-bar"]',
    rows: [{ keys: ["⌘", "⇧", "B"], labelKey: "newBranch", appOnly: true }],
  },
  {
    titleKey: "searchPalette",
    surface: "global",
    rows: [
      { keys: ["↑", "↓"], labelKey: "moveBetweenResults" },
      { keys: ["↵"], labelKey: "openSelectedResult" },
      { keys: ["Esc"], labelKey: "close" },
    ],
  },
  {
    titleKey: "hubRail",
    surface: "topology",
    // The rail draws only with hub projects and the left panel collapsed or the drawer open, never
    // below `md`.
    requiresOnScreen: '[data-testid="topology-hub-rail"]',
    rows: [
      { keys: ["↑", "↓"], labelKey: "prevHub" },
      { keys: ["Home"], labelKey: "firstHub" },
      { keys: ["End"], labelKey: "lastHub" },
    ],
  },
  {
    titleKey: "docsPalette",
    surface: "docs",
    rows: [
      { keys: ["⌘", "K"], labelKey: "openPaletteSearchCmdTag" },
      { keys: ["⌘", "P"], labelKey: "openPaletteAlias" },
      { keys: ["⌘", "O"], labelKey: "openPaletteAlias" },
      { keys: ["⌘", "⇧", "P"], labelKey: "openCommandMode" },
      { keys: ["/"], labelKey: "openPalette" },
      { keys: [k("queryCommandPrefix")], labelKey: "queryCommandPrefix" },
      { keys: ["#"], labelKey: "queryTagPrefix" },
      { keys: ["Tab"], labelKey: "cyclePaletteMode" },
      { keys: ["↑", "↓", "↵", "Esc"], labelKey: "moveExecuteClose" },
      { keys: [k("scroll")], labelKey: "scrollHeading" },
      { keys: [k("click")], labelKey: "clickToc" },
      { keys: [k("click")], labelKey: "tagFilter" },
    ],
  },
];

export function ShortcutSheet({ open, onClose, returnFocusSelector, mapLines }: Props) {
  const t = useTranslations("searchWidgets.shortcuts");
  const tWorkarounds = useTranslations("topology.workarounds");
  const inApp = useSyncExternalStore(subscribeToRuntime, isTauriVaultRuntime, () => false);
  const pathname = stripLocalePrefix(useCommittedAddress().pathname);
  const currentSurface = surfaceForPathname(pathname, useCommittedSearchText('tab') ?? null);
  const [scope, setScope] = useState<ShortcutScope>("current");
  const [wasOpen, setWasOpen] = useState(open);
  // Read once as the sheet opens: a section is on the current-screen tab only when its control is
  // on screen behind the sheet.
  const [onScreen, setOnScreen] = useState<readonly string[]>([]);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setScope("current");
      setOnScreen(sectionsOnScreen());
    }
  }
  const vault = useLocalVaultState("manifest", "example", "partialTotal");
  const folderDestinations = useMemo(
    () => {
      if (vault.example) return EXAMPLE_DESTINATIONS;
      if (!vault.manifest && !vault.partialTotal) return FOLDER_OPTIONAL_DESTINATIONS;
      return destinationsForVaultShape(vault.manifest ? contentsOfFolder(vault.manifest).shape : null);
    },
    [vault.example, vault.manifest, vault.partialTotal],
  );
  const shownDestinations = useDestinationsOnThisSystem(useDestinationsHere(folderDestinations));
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useBodyScrollLock(open);

  const visibleSections = useMemo(
    () =>
      SECTIONS.filter((section) => {
        if (scope !== "current") return sectionVisible(scope, section.surface);
        if (!sectionVisibleForCurrent(currentSurface, section.surface)) return false;
        return section.requiresOnScreen === undefined || onScreen.includes(section.requiresOnScreen);
      }).map((section) => ({
        ...section,
        rows: section.rows.filter(
          (row) => (row.destination === undefined || shownDestinations.has(row.destination)) && (!row.appOnly || inApp),
        ),
      })),
    [scope, currentSurface, onScreen, shownDestinations, inApp],
  );
  const scopes = SHORTCUT_SCOPES.filter((key) => key !== currentSurface);
  const showMapLines =
    Boolean(mapLines) && currentSurface === "topology" && (scope === "current" || scope === "topology" || scope === "all");
  const currentHasOwnSections =
    scope !== "current" || visibleSections.some((s) => s.surface !== "global");

  useEscapeLayer({ open, onEscape: onClose });

  useEffect(() => {
    if (!open) return;
    /**
     * Do not record `<body>` as the restore target: the opener unmounts as the sheet appears, so
     * activeElement is already body here.
     */
    const active = document.activeElement;
    previousFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    const dialog = dialogRef.current;
    if (!dialog) return;
    dialog.querySelector<HTMLElement>(FOCUSABLE_SELECTOR)?.focus();

    const trapHandler = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;
      const items = Array.from(
        dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
      ).filter((htmlElement) => !htmlElement.hasAttribute("disabled"));
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey) {
        if (document.activeElement === first) {
          event.preventDefault();
          last.focus();
        }
      } else {
        if (document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener("keydown", trapHandler);
    return () => {
      window.removeEventListener("keydown", trapHandler);
      /**
       * When the opener is gone, focus the start of the content (`<main>`) instead of `body`, which
       * would restart Tab from the page top.
       */
      const previous = previousFocusRef.current;
      const named = returnFocusSelector ? document.querySelector<HTMLElement>(returnFocusSelector) : null;
      if (previous?.isConnected) {
        previous.focus();
      } else if (named?.isConnected && !named.closest("[inert]")) {
        named.focus({ preventScroll: true });
      } else {
        document.querySelector<HTMLElement>("main#main")?.focus({ preventScroll: true });
      }
      /** The restored element can still unmount right after closing: watch for focus dropping to
          `body` as the page changes, until the person's next key or pointer press. */
      const dropped = () => !document.activeElement || document.activeElement === document.body;
      const observer = new MutationObserver(() => {
        if (!dropped()) return;
        stop();
        document.querySelector<HTMLElement>("main#main")?.focus({ preventScroll: true });
      });
      const stop = () => {
        observer.disconnect();
        window.removeEventListener("keydown", stop, true);
        window.removeEventListener("pointerdown", stop, true);
      };
      observer.observe(document.body, { subtree: true, childList: true });
      window.addEventListener("keydown", stop, true);
      window.addEventListener("pointerdown", stop, true);
    };
  }, [open, returnFocusSelector]);

  const reducedMotion = useReducedMotion();
  const surfaceMotion = reducedMotion
    ? {
        initial: SHEET_RISE_REDUCED,
        animate: SHEET_SETTLED,
        exit: { ...SHEET_RISE_REDUCED, transition: EXIT_TRANSITION },
        transition: OVERLAY_SPRING_REDUCED,
      }
    : {
        initial: SHEET_RISE,
        animate: SHEET_SETTLED,
        exit: { ...SHEET_RISE, transition: EXIT_TRANSITION },
        transition: MOTION.base,
      };
  const { ref: scrimLockoutRef, onAnimationStart: scrimLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();
  const { ref: dialogLockoutRef, onAnimationStart: dialogLockoutOnAnimationStart } = useExitLockout<HTMLDivElement>();

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          ref={scrimLockoutRef}
          data-interactive-overlay="true"
          onAnimationStart={scrimLockoutOnAnimationStart}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, transition: EXIT_TRANSITION }}
          transition={reducedMotion ? OVERLAY_SPRING_REDUCED : MOTION.base}
          data-shortcut-sheet-responsive-contract="mobile-sheet-sm-floating"
          data-shortcut-sheet-floating-width-token="--topology-shortcut-sheet-floating-width"
          data-shortcut-sheet-radius-token="--radius-sheet"
          className="pointer-events-auto fixed inset-0 z-50 flex justify-center bg-[color:var(--color-backdrop-medium)] items-center p-6"
          onClick={onClose}
        >
          <motion.section
            ref={mergeRefs(dialogRef, dialogLockoutRef)}
            onAnimationStart={dialogLockoutOnAnimationStart}
            initial={surfaceMotion.initial}
            animate={surfaceMotion.animate}
            exit={surfaceMotion.exit}
            transition={surfaceMotion.transition}
            onClick={(event) => event.stopPropagation()}
            // eslint-disable-next-line no-restricted-syntax -- a hand-built modal not yet moved to Dialog
            role="dialog"
            aria-label={t("dialogAriaLabel")}
            aria-modal="true"
            aria-describedby="shortcut-sheet-help"
            className="flex w-full flex-col overflow-hidden border border-[color:var(--color-divider)] bg-[color:var(--color-panel)] shadow-[var(--shadow-elevation-3)] h-auto max-h-[calc(100vh-3rem)] max-w-[var(--topology-shortcut-sheet-floating-width)] rounded-sheet"
          >
            <header className="flex shrink-0 items-center justify-between border-b border-[color:var(--color-border-soft)] px-5 py-4">
              <div>
                <h2 className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
                  {t("title")}
                </h2>
                <p className="mt-1 text-body text-[color:var(--color-text-secondary)]">
                  {t("subtitle")}
                </p>
                <p id="shortcut-sheet-help" className="sr-only">
                  {t("help")}
                </p>
              </div>
              <CloseButton label={t("closeAriaLabel")} onClick={onClose} data-testid="shortcut-sheet-close" />
            </header>

            <div
              role="tablist"
              aria-label={t("scope.ariaLabel")}
              data-testid="shortcut-sheet-scope-tabs"
              className="flex shrink-0 items-center gap-1 border-b border-[color:var(--color-border-soft)] px-5 py-2.5"
            >
              {scopes.map((key) => (
                <button
                  key={key}
                  type="button"
                  // eslint-disable-next-line no-restricted-syntax -- hand-built tabs not yet moved to TabBar
                  role="tab"
                  aria-selected={scope === key}
                  data-testid={`shortcut-sheet-scope-${key}`}
                  onClick={() => setScope(key)}
                  /** 24px like the other segment tabs; the WCAG 2.5.8 minimum target. */
                  className={controlClass({
                    shape: "segment",
                    active: scope === key,
                    className: cn(
                      "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-[color:var(--color-indigo-focus-ring)]",
                      scope !== key &&
                        "hover:bg-[color:var(--color-overlay-2)] hover:text-[color:var(--color-text-secondary)]",
                    ),
                  })}
                >
                  {t(`scope.${key}`)}
                </button>
              ))}
            </div>

            {/* A bottom fade while scroll remains signals more content. */}
            {/*
             * Scroll area height contract: `h-full` resolves against content height and `absolute
             * inset-0` collapses the wrapper, so the wrapper is a relative flex column and the
             * scroller takes `min-h-0 flex-1`.
             */}
            <div className="relative flex min-h-0 flex-1 flex-col">
              {/*
               * Focusable (`tabIndex={0}`) so the region scrolls from the keyboard,
               * with `role="group"` and a name so the stop announces itself
               * (axe `scrollable-region-focusable`).
               */}
              <div
                className="min-h-0 flex-1 overflow-y-auto focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]"
                data-testid="shortcut-sheet-scroll"
                tabIndex={0}
                role="group"
                aria-label={t("scrollRegionLabel")}
              >
              <div className="grid gap-x-6 divide-[color:var(--color-overlay-2)] grid-cols-2 divide-x divide-y-0">
                {visibleSections.map((section) => (
                  <section
                    key={section.titleKey}
                    className="px-5 py-4"
                  >
                    <p className="font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                      {t(`sections.${section.titleKey}`)}
                    </p>
                    <dl className="mt-3 space-y-2.5">
                      {section.rows.map((row, rowIndex) => (
                        <div
                          // Aliased shortcuts can share a label within a section, so the index is
                          // part of the key.
                          key={`${section.titleKey}-${rowIndex}-${row.labelKey}`}
                          className="flex items-center justify-between gap-4"
                        >
                          <dt className="text-body text-[color:var(--color-text-secondary)]">
                            {row.labelIn ? tWorkarounds(row.labelKey) : t(`rows.${row.labelKey}`)}
                          </dt>
                          <dd className="flex shrink-0 items-center gap-1">
                            {((isApplePlatform() ? undefined : row.keysElsewhere) ?? row.keys).map((key, i) => (
                              <kbd
                                key={`${row.labelKey}-${i}`}
                                className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-chip border border-[color:var(--color-overlay-3)] bg-[color:var(--color-elevated)] px-1.5 font-mono text-label tabular-nums text-[color:var(--color-text-secondary)]"
                              >
                                {typeof key === "string" ? keyName(key) : t(`keys.${key.i18nKey}`)}
                              </kbd>
                            ))}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </section>
                ))}
              </div>
                {!currentHasOwnSections ? (
                  <p
                    data-testid="shortcut-sheet-current-empty"
                    className="px-5 pb-4 text-label leading-label text-[color:var(--color-text-quaternary)] [word-break:keep-all]"
                  >
                    {t("scope.emptyCurrent")}
                  </p>
                ) : null}
                <div
                  data-testid="shortcut-sheet-words"
                  className="border-t border-[color:var(--color-overlay-2)] px-5 py-4"
                >
                  {showMapLines ? (
                    <section data-testid="shortcut-sheet-map-lines" className="text-body text-[color:var(--color-text-tertiary)]">
                      <p className="mb-1.5 font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                        {t("glossary.relationsTitle")}
                      </p>
                      {mapLines}
                    </section>
                  ) : null}
                  <p
                    className={cn(
                      "font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]",
                      showMapLines ? "mt-3" : undefined,
                    )}
                  >
                    {t("glossary.title")}
                  </p>
                  <dl className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                    {GLOSSARY_TERMS.map((term) => (
                      <div key={term} className="flex items-baseline gap-1.5 text-body">
                        <dt className="shrink-0 font-[var(--font-weight-signature)] text-[color:var(--color-text-secondary)]">
                          {t(`glossary.${term}Term`)}
                        </dt>
                        <dd className="text-[color:var(--color-text-tertiary)]">
                          {t(`glossary.${term}Definition`)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              </div>
              <div
                aria-hidden
                data-testid="shortcut-sheet-scroll-fade"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-[var(--topology-shortcut-sheet-scroll-fade)]"
                style={{
                  background:
                    "linear-gradient(to top, var(--color-panel), transparent)",
                }}
              />
            </div>

            <footer className="shrink-0 border-t border-[color:var(--color-overlay-2)] bg-[color:var(--color-overlay-1)] px-5 py-3">
              <p className="font-mono text-caption uppercase tracking-[var(--tracking-caps-14)] text-[color:var(--color-text-quaternary)]">
                <kbd className="rounded-micro border border-[color:var(--color-overlay-3)] px-1 py-0.5 tabular-nums">
                  ?
                </kbd>{" "}
                {t("footer")}
              </p>
            </footer>
          </motion.section>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
