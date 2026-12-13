import type { Dispatch, SetStateAction, ComponentProps } from 'react';
import { Link } from '@/shared/ui/routing/link';
import { useTranslations } from 'use-intl';
import { ArrowLeft, ClipboardCheck, Menu, PanelLeft, Search } from 'lucide-react';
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
  selectedSlug,
  handleSelect,
  handleCloseDocTab,
  setPaletteQuery,
  treeToolsHostRef,
  showPageHeading,
}: {
  legacyDocumentMode: boolean;
  docListCollapsed: boolean;
  conceptDocumentsAddress: AppAddress;
  setSourceTreeOpen: Dispatch<SetStateAction<boolean>>;
  toggleDocListCollapsed: () => void;
  setAdvancedOpen: (open: boolean) => void;
  openContract: () => void;
  openDocTabs: ComponentProps<typeof DocsVaultTabStrip>['tabs'];
  selectedSlug: string | null;
  handleSelect: (slug: string, query?: string) => void;
  handleCloseDocTab: (slug: string) => void;
  setPaletteQuery: Dispatch<SetStateAction<string | null>>;
  treeToolsHostRef?: (element: HTMLDivElement | null) => void;
  showPageHeading: boolean;
}) {
  const t = useTranslations('docsVault');
  const hostsTreeTools = treeToolsHostRef !== undefined;

  // While the list is expanded, zone-l ends at the document pane's left edge so tabs sit
  // over the pane (list width − header padding − zone gap).
  const identityZone = (
    <div
      data-docs-header-zone="identity"
      className={cn(
        "flex w-full min-w-0 flex-none flex-wrap items-center gap-2 md:w-auto md:flex-nowrap",
        hostsTreeTools ? "md:gap-1.5" : "md:gap-3",
        legacyDocumentMode
          ? "lg:w-auto"
          : docListCollapsed
          ? "lg:w-auto"
          : hostsTreeTools
          ? "lg:w-[calc(var(--docs-list-width)-1rem)]"
          : "lg:w-[calc(var(--docs-list-width)-1.5rem)]",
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
        className="min-h-[var(--chrome-tile-size)] flex-none justify-center hover:border-[color:var(--color-indigo-line-a35)] hover:text-[color:var(--color-text-primary)] lg:hidden"
        aria-label={t('header.openTreeAriaLabel')}
        title={t('header.openTreeTitle')}
      >
        <Menu size={ICON_SIZE.md} aria-hidden />
        <span className="hidden sm:inline">{t('header.openTreeTitle')}</span>
      </Chip>
      <DocsHeaderTile
        icon={<PanelLeft size={ICON_SIZE.lg} aria-hidden />}
        title={docListCollapsed ? t('header.docListExpand') : t('header.docListCollapse')}
        active={docListCollapsed}
        aria-expanded={!docListCollapsed}
        onClick={toggleDocListCollapsed}
        className="hidden lg:inline-flex"
      />
      <DocsHeaderTile
        icon={<ClipboardCheck size={ICON_SIZE.lg} aria-hidden />}
        title={t('header.contractToggleShow')}
        data-testid="docs-open-folder-check"
        onClick={openContract}
      />
      {hostsTreeTools ? (
        <div ref={treeToolsHostRef} data-testid="docs-header-tree-tools" className="ml-auto hidden pr-1 lg:flex" />
      ) : null}
    </div>
  );
  // `self-stretch` fills the header height so the active tab covers the baseline.
  const tabsZone = (
    <div
      data-docs-header-zone="tabs"
      className="hidden min-w-0 flex-1 self-stretch lg:flex"
    >
      <DocsVaultTabStrip
        tabs={openDocTabs}
        activeSlug={selectedSlug}
        onActivate={handleSelect}
        onClose={handleCloseDocTab}
        t={t}
      />
    </div>
  );
  const toolsZone = (
    <div className={cn("flex w-full flex-none flex-wrap items-center justify-end gap-2 md:ml-auto md:w-auto md:flex-nowrap", hostsTreeTools && "lg:pl-2")}>
      <DocsHeaderTile
        icon={<Search size={ICON_SIZE.lg} aria-hidden />}
        title={t('header.paletteTooltip')}
        aria-label={t('header.paletteAriaLabel')}
        onClick={() => {
          setAdvancedOpen(false);
          setPaletteQuery('');
        }}
      />
      <div className="lg:hidden">
        <AppSettingsMenu mode="local" triggerVariant="chrome-tile" />
      </div>
    </div>
  );

  // `isolate` and `z-10` are a pair: `isolate` confines the header's stacking, and `z-10`
  // lifts the header over the reading pane so its dropdowns are not covered. Keep it
  // below `--z-map-scrim` (25) and `--z-dialog` (60).
  return (
    <header className={cn("relative isolate z-10 flex min-h-14 flex-none flex-wrap items-center gap-x-3 gap-y-2 bg-[color:var(--color-panel)] px-3 py-2 md:h-11 md:min-h-0 md:flex-nowrap md:gap-2 md:px-4 md:py-0", hostsTreeTools && "lg:gap-0")}>
      {showPageHeading ? (
        <h1 className="sr-only">
          {legacyDocumentMode ? t('compatibility.title') : t('header.title')}
        </h1>
      ) : null}
      <span
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-px bg-[color:var(--color-border-soft)]"
      />
      {identityZone}
      {tabsZone}
      {toolsZone}
    </header>
  );
}
