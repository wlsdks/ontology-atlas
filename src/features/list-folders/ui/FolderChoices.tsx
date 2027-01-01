import { FolderMinus, FolderPlus, PencilLine } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { MenuChoice } from '@/shared/lib/features/list-seat';
import { MenuChoiceRow } from '@/shared/ui/surfaces/menu-choice-row';
import { menuRow, menuRule } from '@/shared/ui/surfaces/menu-surface';

import type { ProjectFolder } from '../model/project-folders';

/** For a project: the folders it can stand in, one of its own, or none. */
export function ProjectChoices({ folders, own, choose, onPut, onMake }: { folders: readonly ProjectFolder[]; own: ProjectFolder | null; choose: MenuChoice; onPut: (id: string | null) => void; onMake: () => void }) {
  const t = useTranslations('listFolders');
  return (
    <>
      {folders.map(({ id, name }) => <MenuChoiceRow key={id} role="menuitemradio" isOn={own?.id === id} title={name} onPress={choose(() => onPut(id))}>{name}</MenuChoiceRow>)}
      {folders.length > 0 ? <div role="separator" className={menuRule('app')} /> : null}
      {own ? <button type="button" role="menuitem" onClick={choose(() => onPut(null))} className={menuRow('app')}><FolderMinus aria-hidden /><span className="truncate">{t('takeOut')}</span></button> : null}
      <button type="button" role="menuitem" onClick={choose(onMake)} className={menuRow('app')}><FolderPlus aria-hidden /><span className="truncate">{t('intoNewFolder')}</span></button>
    </>
  );
}

export function FolderChoices({ choose, onRename, onRemove }: { choose: MenuChoice; onRename: () => void; onRemove: () => void }) {
  const t = useTranslations('listFolders');
  return (
    <>
      <button type="button" role="menuitem" onClick={choose(onRename)} className={menuRow('app')}><PencilLine aria-hidden /><span className="truncate">{t('renameFolder')}</span></button>
      <button type="button" role="menuitem" onClick={choose(onRemove)} className={menuRow('app')}><FolderMinus aria-hidden /><span className="truncate">{t('removeFolder')}</span></button>
    </>
  );
}
