import { useState } from 'react';
import { FolderPlus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { ProjectBoxes } from '@/shared/lib/features/list-seat';
import { menuRow } from '@/shared/ui/surfaces/menu-surface';

import { foldedFolders, folderKey, idIn, projectFolders, putIn } from '../model/project-folders';
import { FolderBoxes } from './FolderBoxes';
import { FolderChoices, ProjectChoices } from './FolderChoices';

/** The person's folders in the list: the pointer, `Alt` with an arrow and a menu move a project in and out. */
export function useFolders(): ProjectBoxes {
  const t = useTranslations('listFolders');
  const folders = projectFolders.use();
  const folded = foldedFolders.use();
  const [renaming, setRenaming] = useState<string | null>(null);
  const folderOf = (path: string) => folders.find(({ projects }) => projects.includes(path)) ?? null;
  /** Makes a folder, with a project in it or empty, and asks for its name. */
  const make = (path: string | null) => {
    const id = crypto.randomUUID();
    const others = folders.map((folder) => ({ ...folder, projects: folder.projects.filter((one) => one !== path) }));
    projectFolders.write([...others, { id, name: t('newFolder'), projects: path === null ? [] : [path] }]);
    setRenaming(id);
  };
  return {
    boxes: folders.map(({ id, projects }) => ({ key: folderKey(id), projects, isFolded: folded.includes(id) })),
    put: (path, { into, after }) => projectFolders.write(putIn(folders, path, into && idIn(into), after)),
    told({ path, name }, into) {
      const from = folderOf(path);
      const to = folders.find(({ id }) => into !== null && id === idIn(into)) ?? null;
      if (to === from) return null;
      return to ? t('movedInto', { project: name, folder: to.name }) : t('movedOut', { project: name, folder: from!.name });
    },
    draw: (shown, list) => <FolderBoxes folders={folders} folded={folded} shown={shown} list={list} renaming={renaming} onRename={setRenaming} />,
    menu: {
      label: t('sort'),
      ofProject: (path, choose, putLast) => <ProjectChoices folders={folders} own={folderOf(path)} choose={choose} onPut={(id) => putLast(id && folderKey(id))} onMake={() => make(path)} />,
      ofBox: ({ key, projects: [first] }, choose, list) => (
        <FolderChoices
          choose={choose}
          onRename={() => setRenaming(idIn(key))}
          onRemove={() => {
            list.focusOnceDrawn(first ? { project: first.path } : null);
            projectFolders.write(folders.filter(({ id }) => id !== idIn(key)));
            foldedFolders.write(folded.filter((id) => id !== idIn(key)));
          }}
        />
      ),
    },
    option: (close) => (
      <button type="button" role="menuitem" data-testid="work-new-folder" onClick={() => { close(); make(null); }} className={menuRow('app')}><FolderPlus aria-hidden /><span className="min-w-0 flex-1 truncate">{t('newFolder')}</span></button>
    ),
  };
}
