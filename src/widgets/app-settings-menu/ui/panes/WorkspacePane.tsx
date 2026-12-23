import { useEffect, useState, type MouseEvent as ReactMouseEvent } from 'react';
import { HardDrive, Plug } from 'lucide-react';
import { DESTINATION_ICON } from '@/shared/config/destination-icon';
import { useTranslations } from 'use-intl';
import { Link } from '@/shared/ui/routing/link';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { createVaultFileMapCheckStore, createVaultFileRoundStore } from '@/entities/library-round';
import { useVaultConnectors } from '@/features/mcp-connectors';
import { BlockImportModule } from '@/features/ontology-blocks';
import { useVaultProblemCounts } from '@/features/vault-ontology';
import { folderCountsLabel } from '@/features/vault-switch';
import { DESTINATION_ADDRESS, MCP_CONNECTORS_ADDRESS } from '@/shared/config/destinations';
import { listAutomations } from '@/shared/lib/automations/tauri-automations';
import { cn } from '@/shared/lib/cn';
import { createVaultFileProjectSourceStore } from '@/shared/lib/project-source/project-source-store';
import { gitStatus, type GitStatusResult } from '@/shared/lib/git/tauri-git';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { openTauriVaultInFinder } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import { useRevealFailure } from '@/shared/lib/failures/reveal-failure';
import { useToast } from '@/shared/ui/toast/toast';
import {
  getTauriVaultRootPath,
} from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { problemCaptionCounts } from '../../model/problem-caption-counts';
import { controlClass } from '@/shared/ui/control-class';
import { Chip, RowButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { withRouteFocus, rememberRouteFocusIntent } from '@/shared/ui/routing/route-focus-manager';
import { SETTINGS_SECTION_SCOPE } from '../../model/catalog/settings-catalog-entry';
import {
  ArmedChip,
  DETAIL_TOGGLE_CHIP,
  SETTINGS_SECTION_LABEL,
  SettingsDoorRow,
  SettingsGroup,
  SettingsRow,
} from '../settings-primitives';
import { MeaningSearchSettings } from '../pane-settings/MeaningSearchSettings';
import { OntologyResetSettings } from '../pane-settings/OntologyResetSettings';
import { VaultShapeSettings } from '../pane-settings/VaultShapeSettings';
import { screenPathOf } from '@/shared/lib/navigation/app-address';

interface Kept {
  rounds: { count: number; paused: number } | null | 'failed';
  projectSources: number | null | 'failed';
  git: GitStatusResult | null | 'none' | 'failed';
}

function recentKey(record: LocalFsHandleRecord): string {
  return record.desktopRootPath ?? `${record.id}:${record.name}`;
}

/** A damaged or refused file answers with an empty list beside its status; only these two mean the list is the folder's. */
const wasRead = (status: 'ok' | 'missing' | 'malformed' | 'unavailable' | 'newer') => status === 'ok' || status === 'missing';

const NOTHING_READ: Kept = { rounds: null, projectSources: null, git: null };

/** Every automation the Automations screen lists for the folder: an organization folder keeps files of its own, any other its schedules. */
async function readAutomations(
  handle: FileSystemDirectoryHandle,
  root: string | null,
  organization: boolean,
): Promise<{ count: number; paused: number } | 'failed'> {
  if (organization) {
    const listing = root ? await listAutomations(root, 'organization') : null;
    return listing ? { count: listing.automations.length + listing.notListed, paused: 0 } : 'failed';
  }
  const [rounds, mapChecks] = await Promise.all([createVaultFileRoundStore(handle).read(), createVaultFileMapCheckStore(handle).read()]);
  if (!wasRead(rounds.status) || !wasRead(mapChecks.status)) return 'failed';
  const schedules = [...rounds.state.rounds, ...mapChecks.state.rounds];
  return { count: schedules.length, paused: schedules.filter(({ enabled }) => !enabled).length };
}

function useKeptInFolder(
  handle: FileSystemDirectoryHandle | null,
  root: string | null,
  organization: boolean,
): Kept {
  const [kept, setKept] = useState<{ handle: FileSystemDirectoryHandle; value: Kept } | null>(null);
  useEffect(() => {
    if (!handle) return undefined;
    let cancelled = false;
    const merge = (part: Partial<Kept>) => {
      if (cancelled) return;
      setKept((previous) => ({
        handle,
        value: { ...(previous?.handle === handle ? previous.value : NOTHING_READ), ...part },
      }));
    };
    void createVaultFileProjectSourceStore(handle)
      .read()
      .then((result) => merge({ projectSources: wasRead(result.status) ? result.bindings.length : 'failed' }))
      .catch(() => merge({ projectSources: 'failed' }));
    void readAutomations(handle, root, organization)
      .catch(() => 'failed' as const)
      .then((rounds) => merge({ rounds }));
    if (root) {
      void gitStatus(root)
        .then((status) => merge({ git: status && status.initialized ? status : 'none' }))
        .catch(() => merge({ git: 'failed' }));
    }
    return () => {
      cancelled = true;
    };
  }, [handle, organization, root]);
  return kept && kept.handle === handle ? kept.value : NOTHING_READ;
}

export function WorkspacePane({
  mode,
  onClose,
}: {
  mode: 'no-folder' | 'local';
  onClose: () => void;
}) {
  const t = useTranslations('settingsFolder');
  const tNav = useTranslations('nav');
  const tSwitch = useTranslations('vaultSwitch');
  const tPicker = useTranslations('featuresMisc.localVaultPicker');
  const toast = useToast();
  const revealFailure = useRevealFailure();
  const { state: copyState, copy } = useCopyFeedback();
  const localVault = useLocalVaultState('errorCode', 'handle', 'manifest', 'recentVaults', 'status');
  const { forgetRecent, open, openRecent, requestPermission } = useLocalVaultActions();
  // The row whose removal was refused: it is still listed, and says why under itself.
  const [forgetFailed, setForgetFailed] = useState<string | null>(null);
  const scopeTag = (
    <span className={SETTINGS_SECTION_LABEL}>
      {tNav(`settingsMenu.scope.${SETTINGS_SECTION_SCOPE.workspace}`)}
    </span>
  );

  const isLoaded = localVault.status === 'loaded';
  const loadedHandle = isLoaded ? localVault.handle : null;
  const vaultRootPath = loadedHandle ? (getTauriVaultRootPath(loadedHandle) ?? null) : null;
  const vaultBusy = localVault.status === 'opening' || localVault.status === 'loading';
  const problems = useVaultProblemCounts();
  const validation = isLoaded ? problemCaptionCounts(problems) : null;

  const connectors = useVaultConnectors(loadedHandle);

  const vaultAddress = DESTINATION_ADDRESS.docs;
  const handleVaultNavigate = (event: ReactMouseEvent<HTMLAnchorElement>) => {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return;
    }
    rememberRouteFocusIntent(screenPathOf(vaultAddress));
  };

  const contents = contentsOfFolder(localVault.manifest);
  const kept = useKeptInFolder(loadedHandle, vaultRootPath, contents.folderKind === 'fde');
  // The folder lists' own words, so one folder reads the same number here and on the start screen.
  const counts = folderCountsLabel(
    contents.folderKind === 'fde'
      ? { ...contents, organization: { documents: contents.organizationDocumentCount, sources: contents.sourceCount } }
      : contents,
    tSwitch,
  );
  const folderCaption =
    localVault.status === 'error'
      ? localVault.errorCode === 'grant-needed'
        ? t('folderErrorGrantNeeded')
        : localVault.errorCode === 'newer-grants'
        ? t('folderErrorNewerGrants')
        : localVault.errorCode === 'path-missing'
          ? t('folderErrorPathMissing')
          : localVault.errorCode === 'permission-denied'
            ? t('folderErrorPermissionDenied')
            : localVault.errorCode === 'root-rejected'
              ? t('folderErrorRootRejected')
              : t('folderErrorFallback')
      : localVault.status === 'permission-needed'
        ? t('folderPermissionCaption')
        : isLoaded
          ? validation
            ? t('folderDocCountIssues', {
                counts,
                errors: validation.errorCount,
                warnings: validation.warningCount,
              })
            : counts
          : undefined;

  const reading = t('kept.reading');
  const failed = t('kept.readFailed');
  const connectorsCaption = !loadedHandle
    ? t('kept.noFolder')
    : connectors.status === 'loading'
      ? reading
      : connectors.status !== 'ready'
      ? failed
      : connectors.connectors.length > 0
        ? t('kept.connectorsAllowed', {
            total: connectors.connectors.length,
            count: connectors.connectors.filter(connectors.allowedHere).length,
          })
        : t('kept.connectorsCount', { count: connectors.connectors.length });
  const schedulesCaption = !loadedHandle
    ? t('kept.noFolder')
    : kept.rounds === 'failed'
      ? failed
      : kept.rounds
      ? t('kept.schedulesCount', { count: kept.rounds.count, paused: kept.rounds.paused })
      : reading;
  const gitCaption = !loadedHandle
    ? t('kept.noFolder')
    : kept.git === 'failed'
      ? failed
      : kept.git === 'none'
      ? t('kept.gitNone')
      : kept.git
        ? t('kept.gitRepo', {
            branch: kept.git.branch ?? 'HEAD',
            remote: kept.git.hasOrigin === undefined ? 'unknown' : kept.git.hasOrigin ? 'yes' : 'no',
          })
        : reading;
  const projectSourcesCaption = !loadedHandle
    ? t('kept.noFolder')
    : kept.projectSources === 'failed'
      ? failed
      : kept.projectSources === null
      ? reading
      : t('kept.projectSourcesCount', { count: kept.projectSources });

  return (
    <div className="grid min-w-0 gap-4" data-testid="app-settings-workspace-pane">
      <SettingsGroup>
        <SettingsRow
          testId="app-settings-workspace-folder"
          settingId="folder"
          label={t('folderLabel')}
          caption={folderCaption}
          captionTone={
            localVault.status === 'error'
              ? 'danger'
              : localVault.status === 'permission-needed'
                ? 'warning'
                : 'neutral'
          }
          control={
            <>
              <span
                className={cn(
                  'max-w-[10rem] truncate text-body',
                  isLoaded
                    ? 'text-[color:var(--color-text-primary)]'
                    : 'text-[color:var(--color-text-quaternary)]',
                )}
              >
                {isLoaded && localVault.handle
                  ? localVault.handle.name
                  : localVault.status === 'permission-needed'
                    ? (localVault.handle?.name ?? t('folderEmpty'))
                    : t('folderEmpty')}
              </span>
              {localVault.status === 'permission-needed' ? (
                <Chip
                  size="lg"
                  tone="warning"
                  hoverSurface="lift"
                  onClick={() => requestPermission()}
                  className="shrink-0 border-[color:var(--color-amber-source-a35)]"
                >
                  {t('folderPermissionAction')}
                </Chip>
              ) : (
                <Chip
                  size="lg"
                  tone="strong"
                  hoverSurface="lift"
                  hoverBorder="strong"
                  onClick={() => void open()}
                  disabled={vaultBusy}
                  data-testid="app-settings-open-folder"
                  className="shrink-0 border-[color:var(--color-border-soft)]"
                >
                  {vaultBusy
                    ? t('folderOpening')
                    : isLoaded || localVault.status === 'error'
                      ? t('folderChange')
                      : t('folderOpen')}
                </Chip>
              )}
            </>
          }
        />
        {vaultRootPath ? (
          <SettingsRow
            testId="app-settings-vault-path"
            settingId="folder-path"
            label={t('pathLabel')}
            caption={vaultRootPath}
            control={
              <>
                <Chip
                  size="lg"
                  tone="secondary"
                  data-testid="app-settings-copy-vault-path"
                  onClick={() => void copy(vaultRootPath)}
                  aria-label={tPicker('copyPathAriaLabel', { path: vaultRootPath })}
                  className={DETAIL_TOGGLE_CHIP}
                >
                  {copyState === 'copied'
                    ? tPicker('copyPathCopied')
                    : copyState === 'failed'
                      ? tPicker('copyPathFailed')
                      : t('pathCopy')}
                </Chip>
                <Chip
                  size="lg"
                  tone="secondary"
                  data-testid="app-settings-reveal-vault-path"
                  onClick={() => void openTauriVaultInFinder(vaultRootPath).catch((error: unknown) => toast.show(revealFailure(error), 'error'))}
                  aria-label={tPicker('revealPathAriaLabel', { path: vaultRootPath })}
                  className={DETAIL_TOGGLE_CHIP}
                >
                  {t('pathReveal')}
                </Chip>
              </>
            }
          />
        ) : null}
        {!isLoaded && localVault.recentVaults.length > 0
          ? localVault.recentVaults.map((record) => (
              <div
                key={recentKey(record)}
                className="flex min-h-11 flex-wrap items-center gap-2 px-3 py-1.5"
                data-testid="app-settings-recent-vault"
                data-setting-id="folder"
              >
                <RowButton
                  size="sm"
                  hoverSurface="lift"
                  onClick={() => void openRecent(record)}
                  disabled={vaultBusy}
                  aria-label={t('recentOpenAria', { name: record.name })}
                  title={record.desktopRootPath ?? record.name}
                  className="min-w-0 flex-1"
                >
                  <HardDrive
                    size={ICON_SIZE.sm}
                    aria-hidden
                    className="shrink-0 text-[color:var(--color-indigo-accent)]"
                  />
                  <span className="min-w-0">
                    <span className="block truncate text-body text-[color:var(--color-text-secondary)]">
                      {record.name}
                    </span>
                    {record.desktopRootPath ? (
                      <span className="block truncate font-mono text-label text-[color:var(--color-text-quaternary)]">
                        {record.desktopRootPath}
                      </span>
                    ) : null}
                  </span>
                </RowButton>
                <ArmedChip
                  label={t('recentForget')}
                  armedLabel={t('recentForgetArmed')}
                  onConfirm={() =>
                    forgetRecent(record).catch(() => 'refused' as const).then((outcome) =>
                      setForgetFailed(outcome === 'refused' ? recentKey(record) : null),
                    )
                  }
                  testId="app-settings-recent-vault-forget"
                />
                {forgetFailed === recentKey(record) ? (
                  <p
                    role="alert"
                    className="basis-full text-caption text-[color:var(--color-danger-text)]"
                    data-testid="app-settings-recent-vault-forget-failed"
                  >
                    {t('recentForgetFailed', { name: record.name })}
                  </p>
                ) : null}
              </div>
            ))
          : null}
        <VaultShapeSettings />
        <SettingsRow
          testId="app-settings-vault-docs"
          settingId="folder-documents"
          label={t('documentsTitle')}
          caption={mode === 'local' ? t('documentsBodyLocal') : t('documentsBodyStatic')}
          control={
            <Link
              {...withRouteFocus(vaultAddress)}
              onClick={handleVaultNavigate}
              data-testid="app-settings-vault-docs-open"
              className={controlClass({
                shape: 'chip',
                size: 'lg',
                tone: 'secondary',
                hoverInk: 'strong',
                hoverBorder: 'strong',
                className: DETAIL_TOGGLE_CHIP,
              })}
            >
              {mode === 'local' ? t('documentsCtaLocal') : t('documentsCtaStatic')}
            </Link>
          }
        />
        <BlockImportModule
          renderTrigger={(trigger) => (
            <SettingsRow
              testId="app-settings-block-import"
              settingId="folder-import"
              label={trigger.label}
              caption={trigger.error ?? trigger.imported?.status ?? trigger.caption}
              captionTone={trigger.error ? 'danger' : 'neutral'}
              control={
                <>
                  {trigger.imported ? (
                    <Chip size="lg" tone="secondary" data-testid="block-import-undo" onClick={trigger.imported.onUndo} className={DETAIL_TOGGLE_CHIP}>
                      {trigger.imported.undoLabel}
                    </Chip>
                  ) : null}
                  <Chip
                    size="lg"
                    tone="secondary"
                    data-testid="block-import-open"
                    onClick={trigger.onPick}
                    disabled={trigger.disabled}
                    title={trigger.title}
                    className={DETAIL_TOGGLE_CHIP}
                  >
                    {trigger.action}
                  </Chip>
                </>
              }
            />
          )}
        />
        {/* Last: the one row that takes something away. */}
        <OntologyResetSettings />
      </SettingsGroup>

      {vaultRootPath ? <MeaningSearchSettings rootPath={vaultRootPath} /> : null}

      <div className="grid min-w-0 gap-1.5">
        <SettingsGroup label={t('kept.title')} trailing={scopeTag} testId="app-settings-folder-kept">
          <SettingsDoorRow
            settingId="folder-connectors"
            testId="app-settings-folder-door-connectors"
            label={t('kept.connectors')}
            caption={connectorsCaption}
            icon={Plug}
            address={MCP_CONNECTORS_ADDRESS}
            onLeave={onClose}
          />
          <SettingsDoorRow
            settingId="folder-schedules"
            testId="app-settings-folder-door-schedules"
            label={t('kept.schedules')}
            caption={schedulesCaption}
            icon={DESTINATION_ICON.automations}
            address={DESTINATION_ADDRESS.automations}
            onLeave={onClose}
          />
          <SettingsDoorRow
            settingId="folder-git"
            testId="app-settings-folder-door-git"
            label={t('kept.git')}
            caption={gitCaption}
            icon={DESTINATION_ICON.git}
            address={DESTINATION_ADDRESS.git}
            onLeave={onClose}
          />
          <SettingsDoorRow
            settingId="folder-project-sources"
            testId="app-settings-folder-door-projects"
            label={t('kept.projectSources')}
            caption={projectSourcesCaption}
            icon={DESTINATION_ICON.projects}
            address={DESTINATION_ADDRESS.projects}
            onLeave={onClose}
          />
        </SettingsGroup>
        <p
          className="text-body leading-body text-[color:var(--color-text-tertiary)]"
          data-testid="app-settings-folder-kept-caption"
        >
          {t('kept.caption')}
        </p>
      </div>
    </div>
  );
}
