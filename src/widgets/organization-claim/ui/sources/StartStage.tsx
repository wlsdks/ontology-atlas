import type { ReactNode } from 'react';
import { FilePlus2, Pencil, PenLine, Plug, Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState, useVaultSessionIdentityScope } from '@/entities/vault-session';
import { useActiveTurn } from '@/features/work-run';
import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Button, buttonVariants, FeatureStage } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { BAND_PRESS, STRIP_PRESS } from '@/shared/ui/surfaces/banded-body';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { askToAddByHand, type HandKind } from '../../model/hand-request';
import { useWaitingSources } from '../../model/use-waiting-sources';
import { useAddSources } from './use-add-sources';

const LARGE_PRIMARY = cn(buttonVariants({ variant: 'primary', size: 'lg' }));

/** "Add by hand": the map opens with its form on `kind`; Back returns to the screen it was pressed on. */
export function AddByHandLink({ rootPath, kind, size, look, testId, labelClassName }: {
  rootPath: string | null;
  kind: HandKind;
  size?: 'sm' | 'lg';
  /** `quiet` stands under the name of a band, where a button would outweigh it; `ghost` in a strip of chips. */
  look?: 'quiet' | 'ghost';
  testId: string;
  /** Where a crowded header keeps only the mark: the label stays for a reader and as the title. */
  labelClassName?: string;
}) {
  const t = useTranslations('organization');
  return (
    <Link
      to="/$locale/organization-map/"
      data-testid={testId}
      onClick={() => {
        if (rootPath) askToAddByHand(rootPath, kind);
      }}
      title={labelClassName ? t('start.byHand') : undefined}
      className={look === 'quiet' ? cn(BAND_PRESS, 'mt-1.5 gap-1.5') : look === 'ghost' ? STRIP_PRESS : cn(buttonVariants({ variant: 'outline', size }))}
    >
      {look === 'quiet' ? <Pencil size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" /> : look === 'ghost' ? <Plus size={ICON_SIZE.sm} aria-hidden /> : <PenLine size={ICON_SIZE.sm} aria-hidden />}
      <span className={labelClassName}>{t('start.byHand')}</span>
    </Link>
  );
}

/**
 * The two ways to fill an organization folder's screen that has nothing yet, both always there: what
 * an agent needs next (sources, an agent, or the press that reads), and writing it by hand.
 */
export function StartActions({ waiting, agentMissing, read, onAdd, canAdd, byHand, testId }: {
  /** How many sources no agent has read. */
  waiting: number;
  agentMissing: boolean;
  /** The press that reads the waiting sources, or the way to it. */
  read: ReactNode;
  onAdd: () => void;
  canAdd: boolean;
  byHand: ReactNode;
  /** The prefix of the buttons' test ids. */
  testId: string;
}) {
  const t = useTranslations('organization');
  return (
    <div className="flex flex-wrap items-stretch justify-center gap-3">
      {waiting === 0 ? (
        <Button size="lg" data-testid={`${testId}-add-sources-stage`} disabled={!canAdd} aria-haspopup="dialog" onClick={onAdd} className="gap-2">
          <FilePlus2 size={ICON_SIZE.sm} aria-hidden />
          {t('addSources')}
        </Button>
      ) : agentMissing ? (
        <Link {...AGENTS_CHAT_ADDRESS} data-testid={`${testId}-agent-setup`} className={LARGE_PRIMARY}>
          <Plug size={ICON_SIZE.sm} aria-hidden />
          {t('start.connect')}
        </Link>
      ) : read}
      {byHand}
    </div>
  );
}

/** What a screen with nothing yet says under its title: who fills it, or how many sources wait to be read. */
function useStartBody() {
  const t = useTranslations('organization');
  return (waiting: number, agentMissing: boolean) => (waiting > 0 && !agentMissing ? t('start.waitingBody', { count: waiting }) : t('start.body'));
}

/**
 * The stage of an organization folder's screen that has nothing to show yet: the screen's own drawing
 * and title, then the same sentence and the same two ways in on every screen, so none sends the
 * person to another only to be told to connect. While the sources are being read it says that.
 */
export function StartStage({ testId, art, title, rootPath, agentMissing, kind, byHand }: {
  /** The stage's test id; its buttons' ids start with the screen's name in it. */
  testId: string;
  art: () => ReactNode;
  title: string;
  rootPath: string | null;
  agentMissing: boolean;
  /** The kind that would fill this screen. */
  kind: HandKind;
  /** The map's own button, which opens the form where the person stands. */
  byHand?: ReactNode;
}) {
  const t = useTranslations('organization');
  const { manifest } = useLocalVaultState('manifest');
  const { waiting, cited, readNow } = useWaitingSources(rootPath, manifest);
  const add = useAddSources({ rootPath, readNow, drops: false, cited });
  const bodyOf = useStartBody();
  const turn = useActiveTurn(useVaultSessionIdentityScope());
  const screen = testId.split('-')[0] ?? testId;
  if (waiting === null) return null;
  if (turn?.door === 'read-sources') {
    return (
      <FeatureStage data-testid={testId} data-organization-reading art={art} title={t('readingTitle')} body={waiting.length > 0 ? t('readingSources', { count: waiting.length }) : undefined} />
    );
  }
  return (
    <>
      <FeatureStage
        data-testid={testId}
        art={art}
        title={title}
        body={bodyOf(waiting.length, agentMissing)}
        action={(
          <StartActions
            testId={screen}
            waiting={waiting.length}
            agentMissing={agentMissing}
            read={<Link to="/$locale/organization/" data-testid={`${screen}-to-organization`} className={LARGE_PRIMARY}>{t('start.readThere')}</Link>}
            onAdd={add.openAdding}
            canAdd={rootPath !== null}
            byHand={byHand ?? <AddByHandLink rootPath={rootPath} kind={kind} size="lg" testId={`${screen}-add-by-hand`} />}
          />
        )}
      />
      {add.dialogs}
    </>
  );
}
