import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { Check } from 'lucide-react';

import { contentsOfFolder, type StarterShape } from '@/shared/lib/vault-folder/folder-contents';
import { useLocalVaultActions, useLocalVaultState } from '@/entities/vault-session';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { Chip } from '@/shared/ui/controls/controls';
import { useFailureSentence } from '@/shared/lib/failures/use-failure-sentence';
import { useToast } from '@/shared/ui/toast/toast';
import { DETAIL_TOGGLE_CHIP, SettingsRow } from '../settings-primitives';

export function VaultShapeSettings() {
  const t = useTranslations('settings');
  const locale = useLocale();
  const toast = useToast();
  const failureSentence = useFailureSentence();
  const localVault = useLocalVaultState('manifest', 'status');
  const { scaffoldOntology } = useLocalVaultActions();
  const [busy, setBusy] = useState<'map' | 'wiki' | null>(null);
  if (localVault.status !== 'loaded' || !localVault.manifest) return null;
  const shape = contentsOfFolder(localVault.manifest).shape;
  // A map would turn an organization folder into a codebase folder; its wiki writes nothing made for code.
  const organizationFolder = shape.organization && !shape.map;
  const start = async (part: 'map' | 'wiki') => {
    const chosen: StarterShape = { map: part === 'map', wiki: part === 'wiki', organization: organizationFolder };
    setBusy(part);
    try {
      await scaffoldOntology(locale, chosen);
      toast.show(t('workspaceShapeStarted'), 'success');
    } catch (error) {
      toast.show(failureSentence(error, t('workspaceShapeFailed')).sentence, 'error');
    } finally {
      setBusy(null);
    }
  };
  const part = (id: 'map' | 'wiki', present: boolean, label: string, startLabel: string) =>
    present ? (
      <span
        data-testid={`app-settings-shape-${id}`}
        data-present="true"
        className="inline-flex items-center gap-1 text-body text-[color:var(--color-text-secondary)]"
      >
        <Check size={ICON_SIZE.sm} aria-hidden />
        {label}
      </span>
    ) : (
      <Chip
        data-testid={`app-settings-shape-start-${id}`}
        size="lg"
        tone="secondary"
        className={DETAIL_TOGGLE_CHIP}
        onClick={() => void start(id)}
        disabled={busy !== null}
      >
        {startLabel}
      </Chip>
    );
  return (
    <SettingsRow
      testId="app-settings-shape"
      settingId="folder-shape"
      label={t('workspaceShapeLabel')}
      caption={t('workspaceShapeCaption')}
      control={
        <span className="inline-flex flex-wrap items-center justify-end gap-2">
          {organizationFolder ? null : part('map', shape.map, t('workspaceShapeMap'), t('workspaceShapeStartMap'))}
          {part('wiki', shape.wiki, t('workspaceShapeWiki'), t('workspaceShapeStartWiki'))}
        </span>
      }
    />
  );
}
