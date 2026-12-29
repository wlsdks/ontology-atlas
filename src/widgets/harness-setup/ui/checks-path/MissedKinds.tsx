import { useId, useState } from 'react';
import { useNow } from 'use-intl';

import { Button, RowDisclosure } from '@/shared/ui';

import { foundBy, isOrdered, type MissedKind } from '../../model/checks-path/repeated-fixes-kinds';
import { lastLook } from '../../model/checks-path/repeated-fixes-look';
import { ROW_COLUMNS } from './checks-columns';
import { MissedKindDetail } from './MissedKindDetail';
import { FindMissed, type MissedPlace } from './MissedPress';
import { OpeningRow, type RowControl } from './OpeningRow';
import { StageSection } from './StageSection';

type Say = (key: string, values?: Record<string, string | number>) => string;

const MINUTE_MS = 60_000;
/** Fewer than a stage's own sections show: a long list of old faults would push the way to look again off the window. */
const KINDS_SHOWN = 5;

/** The key a kind's row opens by, beside the stage's own rows. */
export const kindKey = (kind: MissedKind) => `missed:${kind.path}`;

/**
 * The kinds of problem the checks missed, the worst first, under After merge's workflows. A row opens
 * a kind with its one press; looking through the history again is folded below.
 */
export function MissedKinds({ kinds, place, control, onFocusKey, say }: {
  kinds: readonly MissedKind[];
  place: MissedPlace;
  control: RowControl;
  onFocusKey: (key: string) => void;
  say: Say;
}) {
  const today = useNow({ updateInterval: MINUTE_MS });
  const [again, setAgain] = useState(false);
  const againId = useId();
  const date = lastLook(place.docs, today);
  const agent = foundBy(place.docs);
  const source =
    date === null || !isOrdered(place.docs) ? say('checks.missed.today.noOverview')
    : agent === null ? say('checks.missed.countedUnnamed', { date })
    : say('checks.missed.counted', { agent, date });
  return (
    <div data-testid="checks-missed" className="min-w-0">
      <StageSection
        id="missed"
        title={say('checks.missed.title', { count: kinds.length })}
        fact={source}
        items={kinds.map((kind) => ({ id: kindKey(kind), kind }))}
        focusKey={control.focusKey}
        shown={KINDS_SHOWN}
        onFold={onFocusKey}
        renderRow={({ id, kind }) => (
          <OpeningRow
            key={id}
            rowKey={id}
            kind="missed"
            columns={ROW_COLUMNS.missed}
            control={control}
            cells={
              <>
                <span className="min-w-0 text-pretty text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">{kind.title}</span>
                <span className="text-right whitespace-nowrap tabular-nums text-[color:var(--color-text-tertiary)]">{say('checks.missed.fixed', { count: kind.times })}</span>
              </>
            }
            facts={() => <MissedKindDetail kind={kind} place={place} say={say} />}
          />
        )}
        foot={
          <Button variant="ghost" size="sm" data-testid="checks-missed-again" aria-expanded={again} aria-controls={againId} onClick={() => setAgain(!again)}>
            {say('checks.missed.today.more')}
          </Button>
        }
        say={say}
      />
      <RowDisclosure open={again} id={againId} className="pt-3">
        <FindMissed place={place} beside say={say} />
      </RowDisclosure>
    </div>
  );
}
