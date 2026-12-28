import { useId, useMemo } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useNow } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { Button } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { lastLook, lookSince, REPEATED_FIXES_FOLDER } from '../../model/checks-path/repeated-fixes-look';
import { useNamedAgent } from '../../model/use-named-agent';
import { ConnectAgent } from './ConnectAgent';
import { missedRequest } from './missed-request';
import { RequestText } from './RequestText';

type Say = (key: string, values?: Record<string, string | number>) => string;

/** Where the request points: the open ontology folder, its notes, and its repository. */
export interface MissedPlace {
  vaultRoot: string;
  repository: string;
  docs: readonly VaultDoc[];
}

const MINUTE_MS = 60_000;
const NOTE = 'text-pretty text-body text-[color:var(--color-text-tertiary)]';

/**
 * The request that finds what the checks missed. Beside the button stand what the agent reads and
 * where that goes, what it writes, and that it is told to leave the code alone; the exact text opens
 * below them. The press is the consent: nothing is sent before it, and it goes to the named agent.
 */
export function FindMissed({ place, beside = false, say }: { place: MissedPlace; beside?: boolean; say: Say }) {
  const { agent, send } = useNamedAgent(place.vaultRoot);
  const navigate = useNavigate({ from: '/$locale' });
  const today = useNow({ updateInterval: MINUTE_MS });
  const last = useMemo(() => lastLook(place.docs, today), [place.docs, today]);
  const since = lookSince(last, today);
  const words = { agent: agent?.label ?? '', folder: REPEATED_FIXES_FOLDER, since };
  const request = agent
    ? missedRequest({ agent: agent.label, repository: place.repository, folder: `${place.vaultRoot}/${REPEATED_FIXES_FOLDER}`, since }, say)
    : null;
  const press = async () => {
    if (request !== null && (await send(request))) void navigate(DESTINATION_ADDRESS.map);
  };

  return (
    <>
      <p className={NOTE}>{say('checks.missed.before.body', words)}</p>
      {agent === null ? (
        <div className="mt-3">
          <ConnectAgent say={say} testId="checks-missed-connect" />
        </div>
      ) : null}
      {request !== null ? (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Button variant={beside ? 'outline' : 'primary'} size="sm" data-testid="checks-missed-send" onClick={() => void press()}>
              <AtlasIcon name="agents" size={ICON_SIZE.md} />
              {say(last === null || beside ? 'checks.missed.find' : 'checks.missed.again')}
            </Button>
            <span className="text-pretty text-label text-[color:var(--color-text-tertiary)]">{say('checks.missed.findCost', words)}</span>
          </div>
          <dl aria-label={say('checks.missed.send.title')} className="mt-4 grid grid-cols-3 gap-x-6">
            {(['reads', 'writes', 'code'] as const).map((line) => (
              <div key={line} className="flex flex-col gap-1">
                <dt className="text-pretty text-body text-[color:var(--color-text-primary)]">{say(`checks.missed.send.${line}`, words)}</dt>
                <dd className={NOTE}>{say(`checks.missed.send.${line}More`, words)}</dd>
              </div>
            ))}
          </dl>
          <RequestText className="mt-3" request={request} label={say('checks.missed.send.show')} testId="checks-missed" />
        </>
      ) : null}
    </>
  );
}

/** What stands under After merge while no page tells of a kind: the question, and the press that answers it. */
export function MissedPress({ place, say }: { place: MissedPlace; say: Say }) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId} data-testid="checks-missed" className="flex min-w-0 flex-col border-b border-[color:var(--color-border-strong)] px-2.5 pt-3 pb-5">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5">
        <h4 id={headingId} className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{say('checks.missed.name')}</h4>
        <span className={NOTE}>{say('checks.missed.when')}</span>
      </div>
      <p className="mt-4 mb-1 text-pretty text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{say('checks.missed.before.title')}</p>
      <FindMissed place={place} say={say} />
    </section>
  );
}
