import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Building2, ChevronLeft, Code2, Folder } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { IconButton } from '@/shared/ui/controls/controls';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { NewFolderFlow, NewFolderHolds, NewFolderPlacedKind } from '../model/use-new-folder';
import { DoorCard } from './DoorCard';
import { NewFolderPlaceStep } from './NewFolderPlaceStep';

/**
 * The New steps, shared by the first-run screen and the switcher's dialog: the kind (Code, FDE,
 * Empty), then for FDE and Empty the creation step. Code has no such step, because its project
 * decides where: it opens the system's folder window at once. Nothing is written until Create or the code confirm.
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
  onRootNameChange,
  onHoldsChange,
  showPreview = true,
}: {
  flow: NewFolderFlow;
  /** Starts on this kind's location step, the host having asked the kind; Back then leaves the steps. */
  startKind?: NewFolderPlacedKind;
  /** Back from the kind step. Omitted where the host closes the steps itself. */
  onExit?: () => void;
  /** Runs before a press that writes, so a dialog host can close first. */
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
  /** What the creation step's preview calls the new folder. */
  onRootNameChange?: (rootName: string) => void;
  /** What an empty folder will hold, as chosen in the creation step. */
  onHoldsChange?: (holds: NewFolderHolds) => void;
  /** List the folder Create writes in the step; a host that draws it beside the step passes `false`. */
  showPreview?: boolean;
}) {
  const t = useTranslations('vaultSwitch.new');
  const [kind, setKind] = useState<NewFolderPlacedKind | null>(startKind ?? null);
  const panel = useRef<HTMLDivElement>(null);
  const cardRefs = useRef<Partial<Record<NewFolderPlacedKind, HTMLButtonElement | null>>>({});
  const previousKind = useRef<NewFolderPlacedKind | null>(null);
  const entered = useRef(false);
  const busy = flow.busy;

  /* Each step takes focus as it enters; Back returns it to the card that led there. The steps
     mounting take it once their first commit is done, unless the person has pressed elsewhere. */
  const focusIntent = useFocusIntent();
  useEffect(() => {
    const returning = kind === null ? previousKind.current : null;
    previousKind.current = kind;
    const first = !entered.current;
    entered.current = true;
    if (returning) cardRefs.current[returning]?.focus();
    else if (!first) panel.current?.focus({ preventScroll: true });
    else if (focusOnEnter) focusIntent.focus(panel, { preventScroll: true });
  }, [kind, focusOnEnter, focusIntent]);

  const Heading = headingLevel === 1 ? 'h1' : 'h2';
  /* The card is disabled while the system window is up, which drops its focus; cancelling gives it back. */
  const codeRef = useRef<HTMLButtonElement>(null);
  const choosing = useRef(false);
  const codeAsked = flow.codeProject.location !== null;
  useEffect(() => {
    if (choosing.current && !flow.codeChoosing && !codeAsked) codeRef.current?.focus({ preventScroll: true });
    choosing.current = flow.codeChoosing;
  }, [flow.codeChoosing, codeAsked]);

  return (
    <div
      ref={panel}
      tabIndex={-1}
      className="grid min-w-0 gap-3 focus:outline-none"
      aria-busy={busy}
      data-testid="new-folder-steps"
      data-step={kind ? 'where' : 'kind'}
    >
      <div className="flex items-center gap-2.5">
        {kind || onExit ? (
          <IconButton
            label={t('back')}
            size="lg"
            onClick={() => (kind && !startKind ? setKind(null) : onExit?.())}
            disabled={busy}
            data-testid="first-run-shape-back"
            hoverSurface="lift"
            className="shrink-0 border border-[color:var(--color-border-strong)] text-[color:var(--color-text-secondary)]"
          >
            <ChevronLeft size={ICON_SIZE.lg} aria-hidden />
          </IconButton>
        ) : null}
        <Heading
          id={headingId}
          className={
            headingLevel === 1
              ? 'min-w-0 flex-1 break-keep text-display font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]'
              : 'min-w-0 flex-1 break-keep text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]'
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
            onClick={flow.chooseCode}
            ref={codeRef}
          />
          <DoorCard
            ref={(node) => { cardRefs.current.organization = node; }}
            Icon={Building2}
            title={t('organizationTitle')}
            meaning={t('organizationMeaning')}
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
        <NewFolderPlaceStep key={kind} kind={kind} flow={flow} onCommit={onCommit} onRootNameChange={onRootNameChange} onHoldsChange={onHoldsChange} showPreview={showPreview} />
      )}
    </div>
  );
}
