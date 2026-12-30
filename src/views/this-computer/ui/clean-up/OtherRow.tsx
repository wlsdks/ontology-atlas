import { Folder } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { MiddleCut } from '@/shared/ui/middle-cut-name/middle-cut-name';

import type { OtherRepository } from '../../model/clean-up-others';
import type { CleanUpRow } from '../../model/clean-up-rows';
import { ListRow } from './ListRow';
import { RowState, type RowNow } from './RowState';
import { SizeBar } from './SizeBar';
import { WholeName } from './WholeName';

const KEEP_OF_PATH = 16;

/** Another repository opened in Atlas. `cleared` is what the press takes of it, `null` where that is nothing. */
export function OtherRow({ other: { path, name, shownPath, size }, cleared, scale }: { other: OtherRepository; cleared: { row: CleanUpRow; now: RowNow } | null; scale: number }) {
  const t = useTranslations('thisComputer.cleanUp');
  const says = cleared?.now.standing.says ?? null;
  const quiet = (words: string) => <span className="text-body text-[color:var(--color-text-tertiary)]">{words}</span>;
  const lane = () => {
    if (cleared) return <SizeBar row={cleared.row} goes="cache" standing={cleared.now.standing} scale={scale} />;
    if (size.kind === 'unmeasured') return <span aria-label={t('notMeasured')} role="img" className="h-5 flex-1 rounded-micro border border-dashed border-[color:var(--color-border-strong)]" />;
    if (size.kind === 'measuring') return quiet(t('measuringSize'));
    if (size.kind === 'otherDisk') return quiet(t('otherDisk'));
    return quiet(t(size.kind === 'unread' ? 'unknownSize' : 'small'));
  };
  return (
    <ListRow id={path} title={path} place="" isAtWork={says === 'clearing'} isStrong={cleared !== null} sign={<Folder className="size-4" />} name={<WholeName name={name} />}
      marks={{ 'data-testid': 'clean-up-other', 'data-path': path, 'data-size': size.kind, 'data-says': says ?? undefined, 'data-gone': cleared?.now.standing.isGone || undefined }}
      fact={cleared && (says || cleared.now.standing.isGone) ? <RowState now={cleared.now} isRemoved={false} plan={null} /> : (
        <span title={path} className="flex min-w-0 font-terminal text-code leading-code text-[color:var(--color-text-tertiary)]"><MiddleCut name={shownPath} keepEnd={KEEP_OF_PATH} /></span>
      )}>
      {lane()}
    </ListRow>
  );
}
