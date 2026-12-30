import { FolderMinus, FolderPlus, PencilLine } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { menuRow, menuRule } from '@/shared/ui/surfaces/menu-surface';

import { projectFolders } from './list-view';
import { Choice } from './SortMenu';
import type { useArrangement } from './use-arrangement';

type Arrangement = ReturnType<typeof useArrangement>;
/** Closes the menu, gives the keyboard back, and then does it. */
type Choose = (act: () => void) => () => void;

/** For a project: the folders it can stand in, one of its own, or none. */
export function ProjectChoices({ path, arrangement, choose, onMade }: { path: string; arrangement: Arrangement; choose: Choose; onMade: (id: string) => void }) {
  const t = useTranslations('workStatus.startWork.list');
  const folders = projectFolders.use();
  const own = arrangement.folderOf(path);
  return (
    <>
      {folders.map(({ id, name }) => <Choice key={id} role="menuitemradio" isOn={own?.id === id} title={name} onPress={choose(() => arrangement.putInto(path, id))}>{name}</Choice>)}
      {folders.length > 0 ? <div role="separator" className={menuRule('app')} /> : null}
      {own ? <button type="button" role="menuitem" onClick={choose(() => arrangement.putInto(path, null))} className={menuRow('app')}><FolderMinus aria-hidden /><span className="truncate">{t('takeOut')}</span></button> : null}
      <button type="button" role="menuitem" onClick={choose(() => onMade(arrangement.make(path)))} className={menuRow('app')}><FolderPlus aria-hidden /><span className="truncate">{t('intoNewFolder')}</span></button>
    </>
  );
}

export function FolderChoices({ id, arrangement, choose, onRename }: { id: string; arrangement: Arrangement; choose: Choose; onRename: (id: string) => void }) {
  const t = useTranslations('workStatus.startWork.list');
  return (
    <>
      <button type="button" role="menuitem" onClick={choose(() => onRename(id))} className={menuRow('app')}><PencilLine aria-hidden /><span className="truncate">{t('renameFolder')}</span></button>
      <button type="button" role="menuitem" onClick={choose(() => arrangement.remove(id))} className={menuRow('app')}><FolderMinus aria-hidden /><span className="truncate">{t('removeFolder')}</span></button>
    </>
  );
}
