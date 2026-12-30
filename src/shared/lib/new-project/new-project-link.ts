import type { NewProjectWanted } from '@/shared/contract/git-history';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { call, type Acts } from '@/shared/lib/atlas-client/call';
import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

type Code = Acts['new_project_clone']['code'];
/** What the page has words for. `unknown` is every other end, also one Atlas cannot tell. */
export type NewProjectRefusal = Code | 'unknown';
const PREFIX = 'new-project-';
const isOurs = (code: string): code is Code => code.startsWith(PREFIX);

export const lookForProject = (wanted: NewProjectWanted | null) => call('new_project_look', { wanted });

/** The folder of the project that is there now, or why there is none. */
export async function makeProject(wanted: NewProjectWanted, folder: string): Promise<{ folder: string } | { refusal: NewProjectRefusal }> {
  const pressed = wanted.kind === 'clone' ? await offerAndPress('new_project_clone', { address: wanted.address, folder }) : await offerAndPress('new_project_make', { name: wanted.name, folder });
  if (pressed.kind === 'unknown') return { refusal: 'unknown' };
  const became = pressed.kind === 'ok' ? pressed.value[0] : { kind: 'not-done' as const, failure: pressed.failure };
  if (became?.kind === 'done') return { folder: became.did.folder };
  return { refusal: became?.kind === 'not-done' && isOurs(became.failure.code) ? became.failure.code : 'unknown' };
}

export const projectStanding = () => call('new_project_standing', {});

export const stopCloning = () => call('new_project_stop', {});

/** Has the person show the folder that new projects go into: `null` when they chose none, `false` for one that cannot hold any. */
export const pickProjectPlace = async (dialogTitle: string): Promise<boolean | null> => (await nativeInvoke()?.<boolean | null>('new_project_place_pick', { dialogTitle })) ?? null;
