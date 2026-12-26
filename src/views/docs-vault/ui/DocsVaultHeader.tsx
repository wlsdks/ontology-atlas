import type { Dispatch, SetStateAction, ComponentProps } from 'react';
import { commandKey } from '@/shared/lib/keyboard/command-key';
import { Link } from '@/shared/ui/routing/link';
import { useTranslations } from 'use-intl';
import { ArrowLeft, ClipboardCheck, Menu, PanelLeft, Plus, Search } from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AppSettingsMenu } from '@/widgets/app-settings-menu';
import { cn } from '@/shared/lib/cn';
import { Chip, controlClass } from '@/shared/ui';
import { DocsHeaderTile } from './header/DocsHeaderTile';
import { DocsVaultTabStrip } from './header/DocsVaultTabStrip';
import type { AppAddress } from '@/shared/lib/navigation/app-address';

export function DocsVaultHeader({
  legacyDocumentMode,
  docListCollapsed,
  conceptDocumentsAddress,
  setSourceTreeOpen,
  toggleDocListCollapsed,
  setAdvancedOpen,
  openContract,
  openDocTabs,
  tabKindOf,
  selectedSlug,
  handleSelect,
  handleCloseDocTab,
  setPaletteQuery,
  treeToolsHostRef,
  showPageHeading,
  onlyCreate,
}: {
  legacyDocumentMode: boolean;
  docListCollapsed: boolean;
  conceptDocumentsAddress: AppAddress;
  setSourceTreeOpen: Dispatch<SetStateAction<boolean>>;
  toggleDocListCollapsed: () => void;
  setAdvancedOpen: (open: boolean) => void;
  openContract: () => void;
  openDocTabs: ComponentProps<typeof DocsVaultTabStrip>['tabs'];
  tabKindOf: ComponentProps<typeof DocsVaultTabStrip>['kindOf'];
  selectedSlug: string | null;
  handleSelect: (slug: string, query?: string) => void;
  handleCloseDocTab: (slug: string) => void;
  setPaletteQuery: Dispatch<SetStateAction<string | null>>;
  treeToolsHostRef?: (element: HTMLDivElement | null) => void;
  showPageHeading: boolean;
  /** In a folder without a document, the one tool drawn: the "+" of the list that is not there yet. */
  onlyCreate: (() => void) | null;
}) {
  const t = useTranslations('docsVault');
  const tSidebar = useTranslations('vaultWidgets.parts.sidebar');
  const hostsTreeTools = treeToolsHostRef !== undefined;

  // While the list is expanded, zone-l ends at the document pane's left edge so tabs sit
  // over the pane (list width − header padding − zone gap).
  const identityZone = (
    <div
      data-docs-header-zone="identity"
      className={cn(
        "flex min-w-0 flex-none items-center gap-2 w-auto flex-nowrap",
        hostsTreeTools ? "gap-1.5" : "gap-3",
        legacyDocumentMode
          ? "w-auto"
          : docListCollapsed
          ? "w-auto"
          : hostsTreeTools
          ? "w-[calc(var(--docs-list-width)-1rem)]"
          : "w-[calc(var(--docs-list-width)-1.5rem)]",
      )}
    >
      {legacyDocumentMode ? (
        <>
          <Link
            {...conceptDocumentsAddress}
            data-testid="docs-compatibility-library-return"
            className={controlClass({
              shape: 'chip',
              size: 'lg',
              className: 'min-h-[var(--chrome-tile-size)] flex-none justify-center hover:border-[color:var(--color-indigo-line-a35)] hover:text-[color:var(--color-text-primary)]',
            })}
          >
            <ArrowLeft size={ICON_SIZE.md} aria-hidden />
            <span>{t('compatibility.back')}</span>
          </Link>
          <span className="text-body font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
            {t('compatibility.title')}
          </span>
        </>
      ) : null}
      <Chip
        size="lg"
        onClick={() => setSourceTreeOpen(true)}
        className="min-h-[var(--chrome-tile-size)] flex-none justify-center hover:border-[color:var(--color-indigo-line-a35)] hover:text-[color:var(--color-text-primary)] hidden"
        aria-label={t('header.openTreeAriaLabel')}
        title={t('header.openTreeTitle')}
      >
        <Menu size={ICON_SIZE.md} aria-hidden />
        <span className="inline">{t('header.openTreeTitle')}</span>
      </Chip>
      <DocsHeaderTile
        icon={<PanelLeft size={ICON_SIZE.lg} aria-hidden />}
        title={docListCollapsed ? t('header.docListExpand') : t('header.docListCollapse')}
        active={docListCollapsed}
        aria-expanded={!docListCollapsed}
        onClick={toggleDocListCollapsed}
        className="inline-flex"
      />
      <DocsHeaderTile
        icon={<ClipboardCheck size={ICON_SIZE.lg} aria-hidden />}
        title={t('header.contractToggleShow')}
        data-testid="docs-open-folder-check"
        onClick={openContract}
      />
      {hostsTreeTools ? (
        <div ref={treeToolsHostRef} data-testid="docs-header-tree-tools" className="ml-auto pr-1 flex" />
      ) : null}
    </div>
  );
  // `self-stretch` fills the header height so the open tab stands on its page.
  const tabsZone = (
    <div
      data-docs-header-zone="tabs"
      className="min-w-0 flex-1 self-stretch flex"
    >
      <DocsVaultTabStrip
        tabs={openDocTabs}
        kindOf={tabKindOf}
        activeSlug={selectedSlug}
        onActivate={handleSelect}
        onClose={handleCloseDocTab}
        t={t}
      />
    </div>
  );
  const toolsZone = (
    <div className={cn("flex flex-none items-center justify-end gap-2 ml-auto w-auto flex-nowrap", hostsTreeTools && "pl-2")}>
      <DocsHeaderTile
        icon={<Search size={ICON_SIZE.lg} aria-hidden />}
        title={t('header.paletteTooltip', { commandKey: commandKey() })}
        aria-label={t('header.paletteAriaLabel')}
        onClick={() => {
          setAdvancedOpen(false);
          setPaletteQuery('');
        }}
      />
      <div className="hidden">
        <AppSettingsMenu mode="local" triggerVariant="chrome-tile" />
      </div>
    </div>
  );

  // `isolate` and `z-10` are a pair: `isolate` confines the header's stacking, and `z-10`
  // lifts the header over the reading pane so its dropdowns are not covered. Keep it
  // below `--z-map-scrim` (25) and `--z-dialog` (60).
  return (
    <header className={cn("relative isolate z-10 flex flex-none items-center bg-[color:var(--color-canvas)] h-11 min-h-0 flex-nowrap gap-2 px-4 py-0", hostsTreeTools && "gap-0")}>
      {showPageHeading ? (
        <h1 className="sr-only">
          {legacyDocumentMode ? t('compatibility.title') : t('header.title')}
        </h1>
      ) : null}
      {onlyCreate ? (
        <DocsHeaderTile
          icon={<Plus size={ICON_SIZE.lg} aria-hidden />}
          title={tSidebar('newDocButtonLabel')}
          data-testid="docs-sidebar-new-doc"
          onClick={onlyCreate}
        />
      ) : (
        <>
          {identityZone}
          {tabsZone}
          {toolsZone}
        </>
      )}
    </header>
  );
}
