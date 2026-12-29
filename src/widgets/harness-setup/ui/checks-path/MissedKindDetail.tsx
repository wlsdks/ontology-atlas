import { FileText } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';

import { docsVaultAddress } from '@/entities/docs-vault';
import { useDocumentDetail } from '@/features/document-detail';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { cn } from '@/shared/lib/cn';
import { Button, controlClass } from '@/shared/ui';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { wholeSentences, type MissedKind } from '../../model/checks-path/repeated-fixes-kinds';
import { useNamedAgent } from '../../model/use-named-agent';
import { ConnectAgent } from './ConnectAgent';
import { lookTodayRequest } from './look-today-request';
import type { MissedPlace } from './MissedPress';
import { RequestText } from './RequestText';

type Say = (key: string, values?: Record<string, string | number>) => string;

const PROSE = 'text-pretty text-body text-[color:var(--color-text-secondary)]';

/**
 * One kind of problem the checks missed, and the press that asks the named agent whether it still
 * stands in today's code. The press is the consent: what it is asked for, who checks it and what leaves
 * the computer stand above it, with the exact text. The agent is found once, not again for each kind.
 */
export function MissedKindDetail({ kind, place, say }: { kind: MissedKind; place: MissedPlace; say: Say }) {
  const { agent, send } = useNamedAgent(place.vaultRoot);
  const navigate = useNavigate({ from: '/$locale' });
  const detail = useDocumentDetail(place.docs.find((doc) => doc.path === kind.path));
  const begins = wholeSentences(detail?.excerpt ?? '');
  const words = { agent: agent?.label ?? '' };
  const request = lookTodayRequest({ repository: place.repository, page: `${place.vaultRoot}/${kind.path}` }, say);
  const press = async () => {
    if (await send(request)) void navigate(DESTINATION_ADDRESS.map);
  };
  return (
    <div data-testid="checks-detail" data-checks-detail="missed" className="flex max-w-[45rem] flex-col gap-4">
      <div className="flex flex-col gap-2">
        {begins === '' ? null : <p className={cn(PROSE, '[overflow-wrap:anywhere]')}>{begins}</p>}
        <Link
          {...docsVaultAddress({ slug: kind.slug })}
          data-testid="checks-missed-open"
          className={cn(controlClass({ shape: 'link', tone: 'accent', hoverInk: 'strong' }), 'gap-1.5 self-start text-body')}
        >
          <FileText size={ICON_SIZE.sm} aria-hidden />
          {say('checks.missed.detail.open')}
        </Link>
      </div>
      {agent ? (
        <div className="flex flex-col gap-2">
          <span className="text-body text-[color:var(--color-text-tertiary)]">{say('checks.missed.send.title')}</span>
          <ul className={cn(PROSE, 'flex flex-col gap-1.5')}>
            {(['answer', 'second', 'reads'] as const).map((line) => (
              <li key={line}>{say(`checks.missed.today.${line}`, words)}</li>
            ))}
          </ul>
          <RequestText className="mt-1" request={request} label={say('checks.missed.send.show')} testId="checks-look-today" />
        </div>
      ) : null}
      {agent === null ? (
        <ConnectAgent say={say} testId="checks-look-today-connect" />
      ) : (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          <Button
            variant="primary"
            size="sm"
            data-testid="checks-look-today"
            disabled={agent === undefined}
            onClick={() => void press()}
            className="h-auto min-h-8 max-w-full py-1 text-center whitespace-normal"
          >
            <AtlasIcon name="agents" size={ICON_SIZE.md} />
            {say('checks.missed.today.look')}
          </Button>
          {agent ? <span className="text-pretty text-label text-[color:var(--color-text-tertiary)]">{say('checks.missed.today.cost', words)}</span> : null}
        </div>
      )}
    </div>
  );
}
