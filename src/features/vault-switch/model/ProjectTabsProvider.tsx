import { createContext, useCallback, useContext, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useNavigate, useRouter } from '@tanstack/react-router';

import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import { useLocalVault } from '@/entities/vault-session';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';

import { projectNames, shortNames } from '../lib/project-tab-names';
import { forgetStepsFrom, nameProjectOfStep, numberOfStep, projectOfStep } from './project-of-step';
import { projectTabOrder } from './project-tab-order';
import { useRecentVaultReachability } from './use-recent-vault-reachability';

export interface TabProject {
  key: string;
  /** Whole, and told apart from its namesakes. */
  name: string;
  /** As its tab writes it where the row has no room for whole names. */
  label: string;
  path: string;
}

export interface ProjectTabsState {
  tabs: readonly TabProject[];
  /** Known to Atlas and there, without a tab; the one opened last first. */
  others: readonly TabProject[];
  /** The open project, or the one on its way. */
  openKey: string | null;
  isOpening: boolean;
  open: (key: string) => void;
  close: (key: string) => void;
  /** The tabs named in `keys` stand first, in that order. */
  arrange: (keys: readonly string[]) => void;
  pickFolder: () => void;
}

const NO_RECORDS: readonly LocalFsHandleRecord[] = [];
const ProjectTabsContext = createContext<ProjectTabsState | null>(null);

/** `null` where the shell shows no tabs. */
export const useProjectTabs = () => useContext(ProjectTabsContext);

/** A picked folder of several projects is one row of the folder list; each of its projects can have a tab. */
function projectsOf(records: readonly LocalFsHandleRecord[]): Map<string, LocalFsHandleRecord> {
  const projects = new Map<string, LocalFsHandleRecord>();
  for (const record of records) {
    for (const one of [record, ...(record.choice?.records ?? [])]) {
      if (one.desktopRootPath && !projects.has(one.desktopRootPath)) projects.set(one.desktopRootPath, one);
    }
  }
  return projects;
}

/** A press on its way: the project it opens, and the tabs that go once it is open. */
interface Pressed {
  key: string;
  closes: readonly string[];
  /** Back or Forward led there, and the address is that of its step. */
  isStep: boolean;
}

/**
 * The projects that stand as tabs on Git. It lives in the shell, because the page and the pane of a
 * folder that opens each draw the row: what was pressed has to outlast both.
 */
export function ProjectTabsProvider({ isShown, children }: { isShown: boolean; children: ReactNode }) {
  const vault = useLocalVault('example', 'handle', 'recentVaults', 'status');
  const { handle, openRecent, open: pick, recentVaults, status } = vault;
  const navigate = useNavigate({ from: '/$locale' });
  const order = projectTabOrder.use();
  const root = handle && !vault.example ? getTauriVaultRootPath(handle) ?? null : null;
  const isBusy = status === 'opening' || status === 'loading';

  const projects = useMemo(() => {
    const known = projectsOf(recentVaults);
    // A folder picked just now is read before it is on the list.
    if (root !== null && handle && !known.has(root)) known.set(root, { id: root, handle, desktopRootPath: root, name: handle.name, createdAt: 0, lastAccessedAt: 0 });
    return known;
  }, [recentVaults, root, handle]);

  const [failures, setFailures] = useState(0);
  const listed = useMemo(() => (isShown ? [...projects.values()] : NO_RECORDS), [isShown, projects]);
  const reachability = useRecentVaultReachability(listed, failures);

  const [pressed, setPressed] = useState<Pressed | null>(null);
  const pressing = useRef<Pressed | null>(null);
  const isSwitching = pressed !== null && (isBusy || root === pressed.key);
  const openKey = isSwitching ? pressed.key : root;

  const hadProjects = useRef(false);
  useEffect(() => {
    if (recentVaults.length > 0) hadProjects.current = true;
    // Before the list is read it is empty too.
    if (hadProjects.current) projectTabOrder.write(projectTabOrder.read().filter((key) => projects.has(key)));
  }, [recentVaults, projects]);

  useEffect(() => {
    if (!isShown || status !== 'loaded' || root === null) return;
    const keys = projectTabOrder.read();
    if (keys.includes(root)) return;
    // A project can open at another folder than its record named, as one whose map lies inside it does.
    const stoodAt = pressed ? keys.indexOf(pressed.key) : -1;
    projectTabOrder.write(stoodAt === -1 ? [...keys, root] : keys.with(stoodAt, root));
  }, [isShown, status, root, pressed]);

  /** A step was made for the press that is on its way: another press meanwhile takes that same one. */
  const hasStep = useRef(false);
  // What the address names is of the repository that is left, and Back returns there; the next one opens on the place it was left on.
  useLayoutEffect(() => {
    if (!pressed) hasStep.current = false;
    if (!isShown || !isBusy || !pressed || pressed.isStep) return;
    void navigate({ to: '/$locale/git/', search: {}, replace: hasStep.current });
    hasStep.current = true;
  }, [isShown, isBusy, pressed, navigate]);

  const openProject = useCallback(
    async (key: string, closing: readonly string[], isStep = false) => {
      const record = projects.get(key);
      if (!record) return;
      const next: Pressed = { key, closes: [...(pressing.current?.closes ?? []), ...closing].filter((closed) => closed !== key), isStep };
      pressing.current = next;
      setPressed(next);
      const { opened } = await openRecent(record);
      if (pressing.current !== next) return;
      pressing.current = null;
      if (opened) projectTabOrder.write(projectTabOrder.read().filter((one) => !next.closes.includes(one)));
      else setFailures((count) => count + 1);
      setPressed(null);
    },
    [projects, openRecent],
  );

  const router = useRouter();
  useEffect(() => {
    if (status === 'loaded' && root !== null) nameProjectOfStep(numberOfStep(router.history.location), root);
  }, [router, status, root]);
  const onStep = useEffectEvent(({ location, action }: Parameters<Parameters<typeof router.history.subscribe>[0]>[0]) => {
    const step = numberOfStep(location);
    if (action.type === 'REPLACE') return;
    if (action.type === 'PUSH') {
      forgetStepsFrom(step);
      return nameProjectOfStep(step, pressing.current?.key ?? root);
    }
    const madeIn = projectOfStep(step);
    if (madeIn === null || madeIn === openKey || !/^\/[^/]+\/git\/?$/.test(location.pathname)) return;
    if (projects.has(madeIn) && projectTabOrder.read().includes(madeIn)) return void openProject(madeIn, [], true);
    // Its tab was closed since: the project that is open stands there, on its own place.
    nameProjectOfStep(step, openKey);
    void navigate({ to: '/$locale/git/', search: {}, replace: true });
  });
  useEffect(() => router.history.subscribe((step) => onStep(step)), [router]);

  const { tabs, others } = useMemo(() => {
    if (!isShown || root === null) return { tabs: [], others: [] };
    const closed = isSwitching ? pressed.closes : [];
    const isThere = (key: string) => projects.has(key) && (key === openKey || reachability?.[key] !== 'missing');
    const keys = order.filter((key) => isThere(key) && !closed.includes(key));
    if (openKey !== null && !keys.includes(openKey)) keys.push(openKey);
    const rest = [...projects.keys()].filter((key) => isThere(key) && !keys.includes(key));
    const named = [...keys, ...rest].map((key) => {
      const record = projects.get(key)!;
      return { key, path: key, name: record.name || record.handle.name };
    });
    const names = projectNames(named);
    const labels = shortNames(names.slice(0, keys.length));
    const all = named.map(({ key, path }, index): TabProject => ({ key, path, name: names[index]!, label: labels[index] ?? names[index]! }));
    return { tabs: all.slice(0, keys.length), others: all.slice(keys.length) };
  }, [isShown, root, isSwitching, pressed, projects, openKey, reachability, order]);

  /** The projects that were open, the last one last. */
  const visited = useRef<readonly string[]>([]);
  useEffect(() => {
    if (status === 'loaded' && root !== null) visited.current = [...visited.current.filter((key) => key !== root), root];
  }, [status, root]);

  const value = useMemo((): ProjectTabsState | null => {
    if (!isShown || root === null) return null;
    return {
      tabs,
      others,
      openKey,
      isOpening: isBusy,
      open: (key) => {
        if (key !== openKey || status === 'error') void openProject(key, []);
      },
      close: (key) => {
        if (key !== openKey) return projectTabOrder.write(projectTabOrder.read().filter((one) => one !== key));
        const at = tabs.findIndex((tab) => tab.key === key);
        const before = visited.current.findLast((one) => one !== key && tabs.some((tab) => tab.key === one));
        const next = before ?? (tabs[at + 1] ?? tabs[at - 1])?.key;
        if (next !== undefined) void openProject(next, [key]);
      },
      arrange: (keys) => projectTabOrder.write([...keys, ...projectTabOrder.read().filter((key) => !keys.includes(key))]),
      pickFolder: () => void pick(),
    };
  }, [isShown, root, tabs, others, openKey, isBusy, status, openProject, pick]);

  return <ProjectTabsContext.Provider value={value}>{children}</ProjectTabsContext.Provider>;
}
