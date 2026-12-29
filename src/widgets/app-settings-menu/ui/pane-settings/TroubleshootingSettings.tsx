import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { revealAppLogFolder } from '@/shared/lib/desktop-shell/tauri-app-logs';
import { useFrameMeter, writeFrameMeter } from '@/shared/lib/preferences/canvas-appearance-preferences';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { contentsOfFolder } from '@/shared/lib/vault-folder/folder-contents';
import { Chip } from '@/shared/ui/controls/controls';

import { useRunningVersion } from '../../model/use-running-version';
import { PANE_CHIP, SegmentSwitch, SettingsGroup, SettingsRow } from '../settings-primitives';

function DiagnosticsRow() {
  const t = useTranslations('settingsAbout');
  const [open, setOpen] = useState(false);
  const feedback = useCopyFeedback();
  return (
    <>
      <SettingsRow
        settingId="diagnostics"
        label={t('rows.diagnostics')}
        caption={t('diagnosticsCaption')}
        testId="app-settings-about-diagnostics"
        control={
          <Chip
            size="lg"
            tone="secondary"
            aria-expanded={open}
            data-testid="app-settings-about-diagnostics-preview"
            onClick={() => setOpen((value) => !value)}
            hoverInk="strong"
              hoverBorder="strong"
              className={PANE_CHIP}
          >
            {open ? t('diagnosticsHide') : t('diagnosticsPreview')}
          </Chip>
        }
      />
      {open ? <DiagnosticsPreview feedback={feedback} /> : null}
    </>
  );
}

function DiagnosticsPreview({ feedback }: { feedback: ReturnType<typeof useCopyFeedback> }) {
  const t = useTranslations('settingsAbout');
  const text = useDiagnosticsText();
  return (
    <div className="grid min-w-0 gap-2 px-3 py-2" data-testid="app-settings-about-diagnostics-text">
      <pre className="whitespace-pre-wrap font-mono text-label leading-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
        {text}
      </pre>
      <div className="flex items-center gap-2">
        <Chip
          size="lg"
          tone="secondary"
          data-testid="app-settings-about-diagnostics-copy"
          onClick={() => void feedback.copy(text)}
          hoverInk="strong"
              hoverBorder="strong"
              className={PANE_CHIP}
        >
          {t('diagnosticsCopy')}
        </Chip>
        <span role="status" aria-live="polite" className="text-label text-[color:var(--color-text-tertiary)]">
          {feedback.state === 'copied'
            ? t('diagnosticsCopied')
            : feedback.state === 'failed'
              ? t('diagnosticsCopyFailed')
              : ''}
        </span>
      </div>
    </div>
  );
}

function useDiagnosticsText(): string {
  const t = useTranslations('settingsAbout.diagnostic');
  const locale = useLocale();
  const reducedMotion = usePrefersReducedMotion();
  const { version } = useRunningVersion();
  const localVault = useLocalVaultState('manifest', 'status');

  const build = t('buildApp', { version: version || t('buildUnknown') });
  const manifest = localVault.status === 'loaded' ? localVault.manifest : null;
  const { conceptCount, shape } = contentsOfFolder(manifest);
  const folder = manifest
    ? t('folderValue', {
        count: conceptCount,
        map: shape.map ? t('yes') : t('no'),
        wiki: shape.wiki ? t('yes') : t('no'),
      })
    : t('folderNone');
  const windowSize =
    typeof window === 'undefined'
      ? ''
      : `${window.innerWidth}×${window.innerHeight} @${window.devicePixelRatio}x`;
  const textSize =
    typeof document === 'undefined'
      ? ''
      : (document.documentElement.getAttribute('data-text-size') ?? 'default');
  const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent;

  return [
    `${t('build')}: ${build}`,
    `${t('surface')}: ${t('surfaceDesktop')}`,
    `${t('userAgent')}: ${userAgent}`,
    `${t('language')}: ${locale}`,
    `${t('textSize')}: ${textSize}`,
    `${t('reduceMotion')}: ${reducedMotion ? t('yes') : t('no')}`,
    `${t('window')}: ${windowSize}`,
    `${t('folder')}: ${folder}`,
  ].join('\n');
}

function LogsRow() {
  const t = useTranslations('settingsAbout');
  const feedback = useCopyFeedback();
  return (
    <SettingsRow
      settingId="logs"
      label={t('rows.logs')}
      caption={feedback.state === 'failed' ? t('logsFailed') : t('logsCaption')}
      captionTone={feedback.state === 'failed' ? 'warning' : 'neutral'}
      testId="app-settings-about-logs"
      control={
        <Chip
          size="lg"
          tone="secondary"
          data-testid="app-settings-about-logs-open"
          onClick={() => void feedback.run(revealAppLogFolder)}
          hoverInk="strong"
              hoverBorder="strong"
              className={PANE_CHIP}
        >
          {t('logsOpen')}
        </Chip>
      }
    />
  );
}

/** What a person reaches for to report a problem or measure the map. */
export function TroubleshootingSettings() {
  const t = useTranslations('nav.settingsMenu');
  const about = useTranslations('settingsAbout');
  const frameMeter = useFrameMeter();
  return (
    <SettingsGroup label={about('groups.trouble')} testId="app-settings-troubleshooting">
      <DiagnosticsRow />
      <LogsRow />
      <SettingsRow
        settingId="frame-meter"
        testId="app-settings-frame-meter"
        label={t('frameMeterLabel')}
        caption={t('frameMeterCaption')}
        control={
          <SegmentSwitch
            ariaLabel={t('frameMeterLabel')}
            testId="app-settings-frame-meter-switch"
            value={frameMeter}
            onChange={writeFrameMeter}
            options={[
              { value: true, label: t('frameMeterOn') },
              { value: false, label: t('frameMeterOff') },
            ]}
          />
        }
      />
    </SettingsGroup>
  );
}
