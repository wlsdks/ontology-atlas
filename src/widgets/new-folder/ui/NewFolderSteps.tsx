import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Building2, Code2, Folder, FolderOpen, House } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { Chip } from '@/shared/ui/controls/controls';
import { SegmentedControl } from '@/shared/ui/fields/segmented-control';

import type { NewFolderFlow, NewFolderHolds, NewFolderPlace, NewFolderPlacedKind } from '../model/use-new-folder';
import { DoorCard } from './DoorCard';

const HOLDS: readonly NewFolderHolds[] = ['map', 'wiki', 'both'];
const HOLDS_COPY = {
  map: { title: 'holdsMapTitle', body: 'holdsMapBody' },
  wiki: { title: 'holdsWikiTitle', body: 'holdsWikiBody' },
  both: { title: 'holdsBothTitle', body: 'holdsBothBody' },
} as const;

/**
 * The New steps, shared by the first-run screen and the switcher's dialog: the kind (Code, FDE,
 * Empty), then for FDE and Empty where it goes. Code has no location step, because its project
 * decides it. Nothing is written until a location row or the code confirm is pressed.
 */
export function NewFolderSteps({
  flow,
  startKind,
  onExit,
  onCommit,
  headingLevel,
  headingId,
  headerEnd,
  focusOnEnter = true,
}: {
  flow: NewFolderFlow;
  /** Starts on this kind's location step, the host having asked the kind; Back then leaves the steps. */
  startKind?: NewFolderPlacedKind;
  /** Back from the kind step. Omitted where the host closes the steps itself. */
  onExit?: () => void;
  /** Runs before a press that opens a picker or writes, so a dialog host can close first. */
  onCommit?: () => void;
  headingLevel: 1 | 2;
  headingId?: string;
  /** Beside the heading: a dialog's close button. */
  headerEnd?: ReactNode;
  /**
   * Focus the steps as they mount. A dialog host passes `false`: its trap reads the opener at
   * mount, after this child's effect, and a focus already inside would hide the opener from it.
   */
  focusOnEnter?: boolean;
}) {
  const t = useTranslations('vaultSwitch.new');
  const [kind, setKind] = useState<NewFolderPlacedKind | null>(startKind ?? null);
  const [holds, setHolds] = useState<NewFolderHolds>('map');
  const panel = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Partial<Record<NewFolderPlacedKind, HTMLButtonElement | null>>>({});
  const previousKind = useRef<NewFolderPlacedKind | null>(null);
  const entered = useRef(false);
  const holdsLabelId = useId();
  const busy = flow.busy;

  /* Each step takes focus as it enters; Back returns it to the card that led there. */
  useEffect(() => {
    const returning = kind === null ? previousKind.current : null;
    previousKind.current = kind;
    const first = !entered.current;
    entered.current = true;
    if (returning) cardRefs.current[returning]?.focus();
    else if (!first || focusOnEnter) panel.current?.focus({ preventScroll: true });
  }, [kind, focusOnEnter]);

  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  const commit = (run: () => void) => {
    onCommit?.();
    run();
  };
  const place = (where: NewFolderPlace) => {
    if (kind) commit(() => flow.create(kind, holds, where));
  };

  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="grid min-w-0 gap-3 focus:outline-none"
      aria-busy={busy}
      data-testid="new-folder-steps"
      data-step={kind ? 'where' : 'kind'}
    >
      {kind || onExit ? (
        <Chip
          tone="muted"
          onClick={() => (kind && !startKind ? setKind(null) : onExit?.())}
          disabled={busy}
          data-testid="first-run-shape-back"
          className="justify-self-start"
        >
          {t('back')}
        </Chip>
      ) : null}
      <div className="flex items-start justify-between gap-3">
        <Heading
          id={headingId}
          className={
            headingLevel === 1
              ? 'min-w-0 break-keep text-display font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]'
              : 'min-w-0 break-keep text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]'
          }
        >
          {kind ? t('whereHeading', { kind }) : t('heading')}
        </Heading>
        {headerEnd}
      </div>

      {kind === null ? (
        <div className="grid auto-rows-fr gap-2">
          <DoorCard
            Icon={Code2}
            title={flow.codeChoosing ? t('busy') : t('codeTitle')}
            body={t('codeBody')}
            testId="first-run-code-project"
            disabled={busy}
            onClick={() => commit(flow.chooseCode)}
          />
          <DoorCard
            ref={(node) => { cardRefs.current.organization = node; }}
            Icon={Building2}
            title={t('organizationTitle')}
            body={t('organizationBody')}
            testId="first-run-organization"
            disabled={busy}
            onClick={() => setKind('organization')}
          />
          <DoorCard
            ref={(node) => { cardRefs.current.empty = node; }}
            Icon={Folder}
            title={t('emptyTitle')}
            body={t('emptyBody')}
            testId="first-run-empty"
            disabled={busy}
            onClick={() => setKind('empty')}
          />
        </div>
      ) : (
        <>
          {kind === 'empty' ? (
            <div className="grid gap-1.5">
              <p id={holdsLabelId} className="px-1 text-label text-[color:var(--color-text-tertiary)]">
                {t('holdsLabel')}
              </p>
              <SegmentedControl
                labelledBy={holdsLabelId}
                value={holds}
                onChange={setHolds}
                busy={busy}
                className="justify-self-start"
                options={HOLDS.map((value) => ({
                  value,
                  label: t(HOLDS_COPY[value].title),
                  testId: `first-run-shape-${value}`,
                }))}
              />
              <p className="px-1 text-label text-[color:var(--color-text-tertiary)]" data-testid="first-run-shape-hint">
                {t(HOLDS_COPY[holds].body)}
              </p>
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <p className="px-1 text-label text-[color:var(--color-text-tertiary)]">{t('whereLabel')}</p>
            <div className="grid auto-rows-fr gap-2">
              <DoorCard
                Icon={House}
                title={flow.homeBusy ? t('homeBusy') : t('homeTitle')}
                body={t('justStartBody')}
                bodyMono
                testId="first-run-just-start"
                disabled={busy}
                onClick={() => place('home')}
              />
              <DoorCard
                Icon={FolderOpen}
                title={flow.scaffolding ? t('scaffolding') : t('chooseTitle')}
                body={t('chooseBody')}
                testId="first-run-create"
                disabled={busy}
                onClick={() => place('choose')}
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
