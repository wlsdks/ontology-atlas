import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';

import { NOTE, PathText, TEXT_ACT } from './panel-parts';

/**
 * The code folder a check needs, connected from inside it: the repository around the ontology with
 * one press, or one the person picks. Either press names the check, which then runs.
 */
export function ConnectCode({ folder, isLooking, isWorking, isChecking, hasFailed, onConnect }: {
  /** The repository the ontology lies in; none is offered outside Git. */
  folder: string | null;
  /** That repository is still being looked for. */
  isLooking: boolean;
  isWorking: boolean;
  isChecking: boolean;
  hasFailed: boolean;
  /** Connects `folder`, or the one then picked. */
  onConnect: (folder: string | null) => void;
}) {
  const t = useTranslations('grayArea');
  const words = useTranslations('codeFolder');
  const busy = isWorking || isChecking;
  return (
    <div data-testid="gray-area-connect" className={cn('space-y-4', isLooking && 'invisible')}>
      {folder ? (
        <div className="space-y-1.5">
          <p className={NOTE}>{t('connectCode.around')}</p>
          <p className={NOTE}><PathText path={folder} className="text-[color:var(--map-panel-text-secondary)]" /></p>
        </div>
      ) : null}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <Button size="sm" busy={busy} busyLabel={t(isChecking ? 'checking' : 'connectCode.connecting')} disabled={isLooking} onClick={() => onConnect(folder)}>
            {t(folder ? 'connectCode.useThis' : 'connectCode.choose')}
          </Button>
          {folder ? <button type="button" className={TEXT_ACT} disabled={busy} onClick={() => onConnect(null)}>{words('chooseOther')}</button> : null}
        </div>
        {hasFailed ? <p role="alert" className={cn(NOTE, 'break-keep text-[color:var(--color-danger-text)]')}>{words('failed')}</p> : null}
        <p className={cn(NOTE, 'break-keep')}>{t('connectCode.note')}</p>
      </div>
    </div>
  );
}
