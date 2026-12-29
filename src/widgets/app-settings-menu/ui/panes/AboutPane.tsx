import { useEffect, useId, useState } from 'react';
import { useTranslations } from 'use-intl';
import { Newspaper } from 'lucide-react';

import { GITHUB_REPO_URL } from '@/shared/config/site/social-links';
import { Chip } from '@/shared/ui/controls/controls';
import { controlClass } from '@/shared/ui/control-class';
import { Dialog } from '@/shared/ui/surfaces/dialog';
import { DialogBody, DialogFooter } from '@/shared/ui/surfaces/dialog-sections';

import { AppUpdateSettings } from '../pane-settings/AppUpdateSettings';
import { TroubleshootingSettings } from '../pane-settings/TroubleshootingSettings';
import { PANE_CHIP, SettingsDoorRow, SettingsGroup, SettingsRow } from '../settings-primitives';

const LICENSES_PATH = '/third-party-licenses.txt';

export function AboutPane({ onLeave }: { onLeave: () => void }) {
  const t = useTranslations('settingsAbout');
  return (
    <div className="grid min-w-0 gap-6" data-testid="app-settings-about">
      <AppUpdateSettings />
      <SettingsGroup label={t('groups.help')}>
        <SettingsDoorRow
          settingId="whats-new"
          label={t('rows.whatsNew')}
          caption={t('whatsNewCaption')}
          icon={Newspaper}
          address={{ to: '/$locale/changelog/' }}
          onLeave={onLeave}
          testId="app-settings-about-whats-new"
        />
        <SettingsRow
          settingId="source"
          label={t('rows.source')}
          caption={t('sourceCaption')}
          testId="app-settings-about-source"
          control={
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              data-testid="app-settings-about-source-link"
              className={controlClass({
                shape: 'chip',
                size: 'lg',
                tone: 'secondary',
                hoverInk: 'strong',
                className: 'shrink-0',
              })}
            >
              <span aria-hidden data-external-link-marker>
                ↗
              </span>
              {t('sourceOpen')}
            </a>
          }
        />
        <LicencesRow />
      </SettingsGroup>
      <TroubleshootingSettings />
    </div>
  );
}

function LicencesRow() {
  const t = useTranslations('settingsAbout');
  const titleId = useId();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState<string | null | undefined>(undefined);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    fetch(LICENSES_PATH)
      .then((response) => (response.ok ? response.text() : Promise.reject(new Error(String(response.status)))))
      .then((body) => {
        if (alive) setText(body);
      })
      .catch(() => {
        if (alive) setText(null);
      });
    return () => {
      alive = false;
      setText(undefined);
    };
  }, [open]);

  return (
    <>
      <SettingsRow
        settingId="licences"
        label={t('rows.licences')}
        caption={t('licencesCaption')}
        testId="app-settings-about-licences"
        control={
          <Chip
            size="lg"
            tone="secondary"
            data-testid="app-settings-about-licences-open"
            onClick={() => setOpen(true)}
            hoverInk="strong"
              hoverBorder="strong"
              className={PANE_CHIP}
          >
            {t('licencesOpen')}
          </Chip>
        }
      />
      <Dialog
        open={open}
        onClose={() => setOpen(false)}
        size="lg"
        labelledBy={titleId}
        testId="app-settings-about-licences-dialog"
        className="flex flex-col gap-4"
      >
        <h2 id={titleId} className="text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {t('licencesTitle')}
        </h2>
        <DialogBody>
          {text ? (
            <pre className="whitespace-pre-wrap font-mono text-label leading-label text-[color:var(--color-text-secondary)] [overflow-wrap:anywhere]">
              {text}
            </pre>
          ) : (
            <p
              role="status"
              className={
                text === null
                  ? 'text-body text-[color:var(--color-status-warning)]'
                  : 'text-body text-[color:var(--color-text-tertiary)]'
              }
            >
              {text === null ? t('licencesFailed') : t('licencesLoading')}
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Chip size="lg" tone="secondary" onClick={() => setOpen(false)} hoverInk="strong"
              hoverBorder="strong"
              className={PANE_CHIP}>
            {t('licencesClose')}
          </Chip>
        </DialogFooter>
      </Dialog>
    </>
  );
}
