import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { call } from '@/shared/lib/atlas-client/call';
import { useFailureLookup } from '@/shared/lib/failures/use-failure-sentence';
import { Button } from '@/shared/ui';
import type { PortLine } from '@/widgets/work-monitor';

import { memoryWords } from '../../model/ports';
import { AreaBody, AreaHead, Card, FactList } from '../frame/AreaParts';
import { EMPHASIS } from './row-parts';
import { FactsPlain, PortTitle } from './ServerArea';

function Step({ at, name, note, isLast = false, children }: { at: number; name: string; note?: string; isLast?: boolean; children?: ReactNode }) {
  return (
    <li className="relative flex gap-3.5 pb-4 last:pb-1.5">
      {isLast ? null : <i aria-hidden className="absolute bottom-1 left-[9px] top-6 w-0.5 rounded-full bg-[color:var(--color-text-primary)] opacity-24" />}
      <span className={`mt-0.5 grid size-5 flex-none place-items-center rounded-full bg-[color:var(--color-overlay-3)] text-label leading-label text-[color:var(--color-text-primary)] ${EMPHASIS}`}>{at}</span>
      <div className="min-w-0 flex-1">
        <p className={`text-body-lg leading-body-lg text-[color:var(--color-text-primary)] ${EMPHASIS}`}>{name}</p>
        {note === undefined ? null : <p className="break-keep text-body leading-body text-[color:var(--color-text-tertiary)]">{note}</p>}
        {children}
      </div>
    </li>
  );
}

/** macOS's AirPlay receiver on a port that a server wants, and the way to switch it off, which only the person can. */
export function AirplayArea({ port, line, leaveOn }: { port: number; line: PortLine; leaveOn: ReactNode }) {
  const t = useTranslations('thisComputer.ports');
  const why = useFailureLookup();
  const [refused, setRefused] = useState<string | null>(null);
  const others = line.ports.filter((each) => each !== port);
  const both = line.ports.length === 2 ? { first: String(line.ports[0]), second: String(line.ports[1]) } : null;
  const facts = [
    ...(others.length === 0 ? [] : [{ name: t('airplay.also'), value: <span className="font-terminal text-terminal">{others.join(', ')}</span> }]),
    ...(line.name === null ? [] : [{ name: t('fact.program'), value: <span>{line.name}<span className="ml-2.5 text-[color:var(--color-text-tertiary)]">{t('airplay.part')}</span></span> }]),
    ...(line.memoryBytes === null ? [] : [{ name: t('fact.memory'), value: memoryWords(line.memoryBytes) }]),
  ];
  return (
    <div data-testid="ports-airplay-area" className="motion-swap-in flex min-h-0 flex-1 flex-col">
      <AreaHead
        title={<PortTitle port={port}>{t('airplay.title')}</PortTitle>}
        second={refused === null ? undefined : <p role="status" className="text-[color:var(--color-danger-text)]">{why(refused)}</p>}
        actions={<Button size="sm" data-testid="ports-open-airplay" onClick={() => void call('airplay_settings_open', {}).then((reply) => setRefused(reply.kind === 'failed' ? reply.failure.code : null))}>{t('openAirplay')}</Button>} />
      <AreaBody>
        {facts.length === 0 ? null : <FactsPlain><FactList facts={facts} /></FactsPlain>}
        <Card label={t('airplay.how')}>
          <ol className="pt-2.5">
            <Step at={1} name={t('airplay.step1')} note={t('airplay.step1Note')} />
            <Step at={2} name={t('airplay.step2')} note={t('airplay.step2Note')} />
            <Step at={3} name={t('airplay.step3')} isLast>
              <div aria-hidden className="mt-2 flex h-12 items-center justify-between rounded-chip bg-[color:var(--color-overlay-2)] px-4 text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">
                {t('airplay.title')}
                <span className="flex h-5.5 w-9.5 items-center rounded-full bg-(--frame-canvas) px-0.5"><i className="size-4.5 rounded-full bg-[color:var(--color-text-secondary)]" /></span>
              </div>
            </Step>
          </ol>
        </Card>
        <Card label={t('ifStopped')}>
          <FactList facts={[
            { name: t('freed'), value: both ? t('airplay.freed', both) : String(port) },
            { name: t('airplay.loses'), value: <span className="break-keep">{t('airplay.losesWhat')}</span> },
            { name: t('staysAsIs'), value: <span className="break-keep">{t('airplay.keepsWhat')}</span> },
            { name: t('airplay.back'), value: <span className="break-keep">{t('airplay.backHow')}</span> },
          ]} />
        </Card>
        {leaveOn}
      </AreaBody>
    </div>
  );
}
