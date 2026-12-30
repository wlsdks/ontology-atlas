import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Download, Folder, FolderGit2, FolderOpen, Plus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { call } from '@/shared/lib/atlas-client/call';
import { cn } from '@/shared/lib/cn';
import { menuItemForKey } from '@/shared/lib/keyboard/menu-keys';
import { useDismissibleMenu } from '@/shared/lib/overlays/use-dismissible-menu';
import { pickTauriSourceDirectory } from '@/shared/lib/vault-folder/native-vault/tauri-project-source';
import { deadline } from '@/shared/lib/scheduling/delays';
import { homeShort } from '@/shared/lib/work-status/home-short';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { IconButton, Surface } from '@/shared/ui';
import { menuRow, menuRule, menuSurface } from '@/shared/ui/surfaces/menu-surface';
import { transientSurface } from '@/shared/ui/surfaces/transient-surface';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { isSameProject } from '../../../model/work/added-projects';
import { FilePath } from '../FilePath';
import { NewProjectDialog, type NewProjectKind } from '../new-project/NewProjectDialog';

const MOST_RECENT = 6;
/** The menu waits no longer for what it offers. */
const OPENS_WITHIN_MS = 200;

/** `+` over the projects: one the person opened before, any folder, a repository to clone, or an empty one. `shown` are those the list has. */
export function AddProject({ shown, onAdd }: { shown: readonly { path: string }[]; onAdd: (path: string) => void }) {
  const t = useTranslations('workStatus.startWork.list');
  const { open, setOpen, ref } = useDismissibleMenu({ closeOnFocusAway: true });
  const [menu, setMenu] = useState<HTMLElement | null>(null);
  const [recent, setRecent] = useState<readonly string[]>([]);
  const [isRefused, setRefused] = useState(false);
  const [making, setMaking] = useState<{ kind: NewProjectKind; isOpen: boolean }>({ kind: 'clone', isOpen: false });
  const opening = useRef(0);
  // It mounts a frame after the press.
  useEffect(() => menu?.querySelector<HTMLElement>('[role=menuitem]')?.focus({ preventScroll: true }), [menu]);
  const press = () => {
    const mine = ++opening.current;
    setRefused(false);
    if (open) return setOpen(false);
    const show = () => {
      cancelWait();
      if (mine === opening.current) setOpen(true);
    };
    const cancelWait = deadline(show, OPENS_WITHIN_MS);
    void call('vault_recent_projects', {}).then((reply) => {
      if (reply.kind === 'ok') setRecent(reply.value.folders);
      show();
    }, show);
  };
  const add = (path: string) => {
    setOpen(false);
    onAdd(path);
  };
  const pick = async () => {
    setRefused(false);
    try {
      const picked = await pickTauriSourceDirectory(t('addProject'));
      if (picked !== null) add(picked);
    } catch {
      setRefused(true);
      setOpen(true);
    }
  };
  const begin = (kind: NewProjectKind) => {
    setOpen(false);
    setMaking({ kind, isOpen: true });
  };
  const endMaking = () => setMaking((before) => ({ ...before, isOpen: false }));
  const walk = (event: KeyboardEvent) => {
    const item = menuItemForKey(menu, event.key);
    if (!item) return;
    event.preventDefault();
    item.focus();
  };
  const offered = recent.filter((path) => !shown.some((one) => isSameProject(one.path, path))).slice(0, MOST_RECENT);
  return (
    <div ref={ref} className="flex-none">
      <IconButton label={t('addProject')} title={t('addProject')} size="sm" data-testid="work-add-project" aria-haspopup="menu" aria-expanded={open} onClick={press}><Plus size={ICON_SIZE.md} aria-hidden /></IconButton>
      <Surface ref={setMenu} open={open} origin="top left" role="menu" aria-label={t('addProject')} data-testid="work-add-project-menu" {...transientSurface('anchored')} className={cn(menuSurface('raised'), 'absolute left-[calc(100%+14px)] top-0 z-20 w-72')}>
        <div onKeyDown={walk}>
          {offered.length > 0 ? (
            <>
              <p className="px-2.5 pb-1 pt-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]">{t('recentProjects')}</p>
              {offered.map((path) => (
                <Row key={path} icon={<Folder aria-hidden />} title={path} testId="work-recent-project" onChoose={() => add(path)}>
                  <span className="min-w-0 flex-none truncate max-w-2/3">{folderName(path)}</span>
                  <FilePath path={homeShort(path.slice(0, -folderName(path).length - 1))} className="ml-auto text-label leading-label text-[color:var(--color-text-tertiary)]" />
                </Row>
              ))}
              <div role="separator" className={menuRule('app')} />
            </>
          ) : null}
          <Row icon={<FolderOpen aria-hidden />} testId="work-pick-folder" onChoose={() => void pick()}>{t('pickFolder')}</Row>
          <Row icon={<Download aria-hidden />} testId="work-clone-project" onChoose={() => begin('clone')}>{t('clone')}</Row>
          <Row icon={<FolderGit2 aria-hidden />} testId="work-make-project" onChoose={() => begin('empty')}>{t('newProject')}</Row>
          {isRefused ? <p role="alert" className="px-2.5 pb-1.5 pt-1 text-label leading-label text-[color:var(--color-status-warning)]">{t('notAProject')}</p> : null}
        </div>
      </Surface>
      <NewProjectDialog
        kind={making.kind}
        isOpen={making.isOpen}
        onClose={endMaking}
        onMade={(folder) => {
          endMaking();
          onAdd(folder);
        }}
      />
    </div>
  );
}

function Row({ icon, title, testId, onChoose, children }: { icon: ReactNode; title?: string; testId: string; onChoose: () => void; children: ReactNode }) {
  return <button type="button" role="menuitem" tabIndex={-1} title={title} data-testid={testId} onClick={onChoose} className={menuRow('app')}>{icon}{children}</button>;
}
