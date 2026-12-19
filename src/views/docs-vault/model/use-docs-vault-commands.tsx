import { useCallback, useMemo, type Dispatch, type SetStateAction } from 'react';
import { useTranslations } from 'use-intl';
import { useNavigate } from '@tanstack/react-router';
import {
  Bot,
  FileText,
  Link2,
  Pencil,
  Plus,
  Printer,
  Search,
  Star,
  Trash2,
} from 'lucide-react';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useLocalVault } from '@/entities/vault-session';
import { buildOntologyStarterAgentVerifyPrompt } from '@/features/docs-vault-local';
import { copyText } from '@/shared/lib/clipboard/copy-text';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { useToast } from '@/shared/ui';
import type { VaultCommand } from '@/widgets/docs-vault';
import type { useDocAccess } from './use-doc-access';
import type { useDocWriteActions } from './use-doc-write-actions';
import type { useDocsVaultFolder } from './use-docs-vault-folder';
import type { useDocsVaultAddress } from './use-docs-vault-url';

export function useDocsVaultCommands({
  src,
  access,
  address,
  writes,
  selectedSlug,
  activeTag,
  setActiveTag,
  setPaletteQuery,
  legacyDocumentMode,
}: {
  src: ReturnType<typeof useDocsVaultFolder>;
  access: ReturnType<typeof useDocAccess>;
  address: ReturnType<typeof useDocsVaultAddress>;
  writes: ReturnType<typeof useDocWriteActions>;
  selectedSlug: string | null;
  activeTag: string | null;
  setActiveTag: Dispatch<SetStateAction<string | null>>;
  setPaletteQuery: Dispatch<SetStateAction<string | null>>;
  legacyDocumentMode: boolean;
}) {
  const { projectsListAddress } = address;
  const { pinnedSet, handleTogglePin } = src;
  const { canEditCurrent, editing, setEditing } = access;
  const {
    handleOpenNewDocDialog,
    handleDeleteCurrent,
    handleExportDocHtml,
    handleInsertToc,
    handleRenameCurrent,
  } = writes;
  const localVault = useLocalVault('handle', 'status');
  const t = useTranslations('docsVault');
  const tPath = useTranslations('copyFilePath');
  const navigate = useNavigate({ from: '/$locale' });
  const toast = useToast();

  // The file's place in the folder, not this window's address: no other program opens that.
  const handleCopyFilePath = useCallback(
    async (slug: string) => {
      const copied = await copyText(`${slug}.md`);
      toast.show(tPath(copied ? 'copied' : 'failed'), copied ? 'success' : 'error');
    },
    [tPath, toast],
  );
  const handleCopyAgentVerifyPrompt = useCallback(async () => {
    // The builder knows the vault path; a fixed `.` points at whatever folder the agent runs in.
    const copied = await copyText(
      buildOntologyStarterAgentVerifyPrompt(
        (localVault.handle ? getTauriVaultRootPath(localVault.handle) : null) ?? '.',
      ),
    );
    toast.show(
      copied ? t('dialog.agentVerifyPromptCopied') : t('dialog.agentVerifyPromptCopyFailed'),
      copied ? 'success' : 'error',
    );
    // `localVault.handle` stays in the deps: the prompt carries the vault's absolute path.
  }, [localVault.handle, t, toast]);

  const commands = useMemo<VaultCommand[]>(() => {
    const selectedDocExists = selectedSlug !== null;
    return [
      {
        id: 'palette',
        label: t('commands.openPalette'),
        icon: <Search size={ICON_SIZE.sm} aria-hidden />,
        shortcut: '⌘K',
        onRun: () => setPaletteQuery(''),
      },
      {
        id: 'palette-tags',
        label: t('commands.findTags'),
        icon: '#',
        shortcut: '⌘K #',
        onRun: () => setPaletteQuery('#'),
      },
      {
        id: 'pin-toggle',
        label: pinnedSet.has(selectedSlug ?? '') ? t('commands.unpinDoc') : t('commands.pinDoc'),
        icon: <Star size={ICON_SIZE.sm} aria-hidden />,
        visible: selectedDocExists,
        onRun: () => {
          if (selectedSlug) handleTogglePin(selectedSlug);
        },
      },
      {
        id: 'copy-file-path',
        label: tPath('label'),
        icon: <Link2 size={ICON_SIZE.sm} aria-hidden />,
        visible: selectedDocExists,
        onRun: () => selectedSlug && void handleCopyFilePath(selectedSlug),
      },
      {
        id: 'copy-agent-verify-prompt',
        label: t('commands.copyAgentVerifyPrompt'),
        icon: <Bot size={ICON_SIZE.sm} aria-hidden />,
        visible: localVault.status === 'loaded',
        onRun: () => void handleCopyAgentVerifyPrompt(),
      },
      {
        id: 'print',
        label: t('commands.print'),
        icon: <Printer size={ICON_SIZE.sm} aria-hidden />,
        visible: selectedDocExists,
        onRun: () => {
          if (typeof window !== 'undefined') window.print();
        },
      },
      {
        id: 'edit',
        label: t('commands.edit'),
        icon: <Pencil size={ICON_SIZE.sm} aria-hidden />,
        visible: canEditCurrent && selectedDocExists && !editing,
        onRun: () => setEditing(true),
      },
      {
        id: 'new-doc',
        label: t('commands.newDoc'),
        icon: <Plus size={ICON_SIZE.sm} aria-hidden />,
        visible: canEditCurrent && !legacyDocumentMode,
        onRun: () => handleOpenNewDocDialog(),
      },
      {
        id: 'rename',
        label: t('commands.rename'),
        keywords: t('commands.renameKeywords'),
        icon: '✎',
        visible: canEditCurrent && selectedDocExists,
        onRun: () => void handleRenameCurrent(),
      },
      {
        id: 'insert-toc',
        label: t('commands.insertToc'),
        icon: '≡',
        visible: canEditCurrent && selectedDocExists,
        onRun: () => void handleInsertToc(),
      },
      {
        id: 'delete',
        label: t('commands.deleteDoc'),
        icon: <Trash2 size={ICON_SIZE.sm} aria-hidden />,
        visible: canEditCurrent && selectedDocExists,
        onRun: () => void handleDeleteCurrent(),
      },
      {
        id: 'export-doc-html',
        label: t('commands.exportDocHtml'),
        icon: <FileText size={ICON_SIZE.sm} aria-hidden />,
        visible: selectedDocExists,
        onRun: () => handleExportDocHtml(),
      },
      {
        id: 'local-refresh',
        label: t('commands.localRefresh'),
        icon: '↻',
        visible: localVault.status === 'loaded',
        onRun: () => void localVault.refresh(),
      },
      {
        id: 'local-close',
        label: t('commands.localClose'),
        icon: '✖',
        visible: localVault.status === 'loaded',
        onRun: () => void localVault.close(),
      },
      {
        id: 'tag-clear',
        label: t('commands.clearTagFilter'),
        icon: '#',
        visible: activeTag !== null,
        onRun: () => setActiveTag(null),
      },
      {
        id: 'projects-list',
        label: t('commands.projectsList'),
        icon: '←',
        onRun: () => {
          // The static export has no locale-less `/projects/` route.
          void navigate(projectsListAddress);
        },
      },
    ];
  }, [
    navigate,
    selectedSlug,
    pinnedSet,
    canEditCurrent,
    editing,
    activeTag,
    projectsListAddress,
    localVault,
    handleCopyFilePath,
    handleCopyAgentVerifyPrompt,
    handleOpenNewDocDialog,
    handleDeleteCurrent,
    handleExportDocHtml,
    handleInsertToc,
    handleRenameCurrent,
    handleTogglePin,
    legacyDocumentMode,
    setPaletteQuery,
    t,
    tPath,
    setActiveTag,
    setEditing,
  ]);
  return { commands };
}
