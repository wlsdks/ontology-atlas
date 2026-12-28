import { FileText } from 'lucide-react';
import type { ReactNode } from 'react';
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
import { InspectorLayout } from '../harness-panes';
import { ConnectAgent } from './ConnectAgent';
import { lookTodayRequest } from './look-today-request';
import type { MissedPlace } from './MissedPress';
import { RequestText } from './RequestText';

type Say = (key: string, values?: Record<string, string | number>) => string;

const SECTION = 'flex flex-col gap-2 border-b border-[color:var(--color-border-soft)] px-6 py-3.5 last:border-b-0';
const FACT_LABEL = 'text-label leading-body text-[color:var(--color-text-quaternary)]';
const PROSE = 'text-pretty text-body text-[color:var(--color-text-secondary)]';

/**
 * One kind of problem the checks missed, and the press that asks the named agent whether it still
 * stands in today's code. The press is the consent: what it reads, who checks it and where the answer
 * comes stand above it, with the exact text.
 */
export function MissedKindDetail({ kind, place, headingId, close, say }: { kind: MissedKind; place: MissedPlace; headingId: string; close: ReactNode; say: Say }) {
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
    <InspectorLayout
      data-testid="checks-detail"
      data-checks-detail="missed"
      bodyClassName="p-0"
      head={
        <div className="flex items-start gap-3">
          <h3 id={headingId} className="min-w-0 flex-1 text-pretty text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)] [overflow-wrap:anywhere]">
            {kind.title}
          </h3>
          {close}
        </div>
      }
      foot={
        agent === null ? (
          <ConnectAgent say={say} testId="checks-look-today-connect" />
        ) : (
          <div className="flex flex-col items-start gap-2">
            <Button
              variant="primary"
              size="md"
              data-testid="checks-look-today"
              disabled={agent === undefined}
              onClick={() => void press()}
              className="h-auto min-h-[var(--control-h-md)] max-w-full justify-center py-1.5 text-center whitespace-normal"
            >
              <AtlasIcon name="agents" size={ICON_SIZE.lg} />
              {say('checks.missed.today.look')}
            </Button>
            {agent ? <p className="text-pretty text-label text-[color:var(--color-text-tertiary)]">{say('checks.missed.today.cost', words)}</p> : null}
          </div>
        )
      }
    >
      <div className={SECTION}>
        {begins === '' ? null : (
          <>
            <span className={FACT_LABEL}>{say('checks.missed.today.begins')}</span>
            <p className={cn(PROSE, '[overflow-wrap:anywhere]')}>{begins}</p>
          </>
        )}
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
        <div className={SECTION}>
          <span className={FACT_LABEL}>{say('checks.missed.send.title')}</span>
          <ul className={cn(PROSE, 'flex flex-col gap-2')}>
            {(['reads', 'second', 'answer'] as const).map((line) => (
              <li key={line}>{say(`checks.missed.today.${line}`, words)}</li>
            ))}
          </ul>
          <RequestText className="mt-1" request={request} label={say('checks.missed.send.show')} testId="checks-look-today" />
        </div>
      ) : null}
    </InspectorLayout>
  );
}
