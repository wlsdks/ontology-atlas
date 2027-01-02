import { docsVaultAddress, OPENED_FROM_NEEDS_YOU } from '@/entities/docs-vault';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import type { CutOffAct } from '@/shared/lib/acts/tauri-cut-off-acts';
import type { Acts } from '@/shared/lib/atlas-client/call';
import { withSearch, type AppAddress } from '@/shared/lib/navigation/app-address';
import { ticketsSearch } from '@/shared/lib/navigation/screen-searches';
import { headingAnchorSlug } from '@/shared/lib/vault-document/heading-anchor';

import type { AnswerSection } from './answer-turn';
import type { ForYouCutOffRow, ForYouRow } from './for-you-row';

/** Unverified, on the line itself where it is known. */
export const unverifiedLineAddress = (slug: string, line: number | null): AppAddress =>
  line === null ? DESTINATION_ADDRESS.unverified : withSearch(DESTINATION_ADDRESS.unverified, { line: `${slug}:${line}` });

/** The document's own page, at the list an answer went into where it is known. */
export const documentAddress = (slug: string, section: AnswerSection | null = null): AppAddress =>
  docsVaultAddress({ slug, hash: section && headingAnchorSlug(section), via: OPENED_FROM_NEEDS_YOU });

interface CutOffScreen {
  address: AppAddress;
  /** The button that opens it, under `action`. */
  button: 'map' | 'workshop' | 'tickets' | 'git';
  /** Which folder of the project it shows. */
  shows: 'inOpenFolder' | 'inCodeFolder';
  /** Its line names no single thing it was to change, and its sentences do without. */
  isUnnamed?: true;
  /** What its line names is the ticket; the other ticket changes name the repository's folder. */
  namesTicket?: true;
}

const MONITOR = { button: 'workshop', shows: 'inCodeFolder' } as const;
const RESOURCES: CutOffScreen = { ...MONITOR, address: withSearch(DESTINATION_ADDRESS.workStatus, { view: 'resources' }) };
const WORKTREES: CutOffScreen = { ...MONITOR, address: withSearch(DESTINATION_ADDRESS.workStatus, { view: 'worktrees' }) };
const TICKETS: CutOffScreen = { address: DESTINATION_ADDRESS.tickets, button: 'tickets', shows: 'inCodeFolder' };
const GIT: CutOffScreen = { address: DESTINATION_ADDRESS.git, button: 'git', shows: 'inOpenFolder', isUnnamed: true };
const CUT_OFF_SCREENS: Partial<Record<keyof Acts, CutOffScreen>> = {
  work_status_cleanup: WORKTREES,
  work_status_cleanup_put_back: WORKTREES,
  server_stop: RESOURCES,
  build_output_clear: { ...RESOURCES, isUnnamed: true },
  build_output_rule_set: { ...RESOURCES, isUnnamed: true },
  task_ask_answer: { ...MONITOR, address: DESTINATION_ADDRESS.workStatus, isUnnamed: true },
  ended_session_go_on: { ...MONITOR, address: DESTINATION_ADDRESS.workStatus },
  cut_off_tasks_let_be: { ...MONITOR, address: DESTINATION_ADDRESS.workStatus },
  task_folder_tidy: { ...MONITOR, address: DESTINATION_ADDRESS.workStatus },
  task_folder_bring_back: { ...MONITOR, address: DESTINATION_ADDRESS.workStatus },
  task_folder_let_go: { ...MONITOR, address: DESTINATION_ADDRESS.workStatus },
  fix_worktree_delete: { address: withSearch(DESTINATION_ADDRESS.map, { lens: 'workarounds' }), button: 'map', shows: 'inOpenFolder' },
  ticket_write: TICKETS,
  ticket_settle: TICKETS,
  ticket_remove: { ...TICKETS, namesTicket: true },
  tickets_rule_add: TICKETS,
  tickets_rule_take_back: TICKETS,
  agent_changes_take_back: GIT,
  auto_pull_set: GIT,
  git_github_follow_set: { address: withSearch(DESTINATION_ADDRESS.git, { tab: 'github' }), button: 'git', shows: 'inOpenFolder' },
  main_forward: GIT,
  git_account_choose: GIT,
  git_account_put_back: GIT,
  git_key_accept: GIT,
  branches_delete: GIT,
  branches_restore: GIT,
};

/** The screen of a change without an ending, and whether it was made in what that screen shows of the open project. */
export function cutOffWhere({ act, on, isOfANewerAtlas, ...isIn }: CutOffAct): { screen: CutOffScreen | null; place: 'here' | 'elsewhere' | 'unknown' } {
  const known = !isOfANewerAtlas && Object.hasOwn(CUT_OFF_SCREENS, act) ? CUT_OFF_SCREENS[act as keyof Acts] : undefined;
  const screen = known && (on !== null || known.isUnnamed) ? known : null;
  const isHere = isIn[screen?.shows ?? 'inCodeFolder'];
  if (isHere === null) return { screen, place: screen ? 'unknown' : 'here' };
  return { screen, place: isHere ? 'here' : 'elsewhere' };
}

/** Where the person can look at what became of it; `null` where Atlas cannot say, or it is another project's. */
export function cutOffAddress({ cutOff }: ForYouCutOffRow): AppAddress | null {
  const { screen, place } = cutOffWhere(cutOff);
  if (place !== 'here' || screen === null) return null;
  const { ticket } = ticketsSearch({ ticket: screen.namesTicket ? cutOff.on : undefined });
  return ticket === undefined ? screen.address : withSearch(screen.address, { ticket });
}

/** The screen where a row is decided, already pointed at it where that screen takes an address. */
export function forYouRowAddress(row: ForYouRow): AppAddress {
  switch (row.kind) {
    case 'ask':
      return row.door;
    case 'session':
      return row.task === null ? DESTINATION_ADDRESS.workStatus : withSearch(DESTINATION_ADDRESS.workStatus, { task: row.task.id });
    case 'kept':
      return documentAddress(row.slug);
    case 'question':
      return unverifiedLineAddress(row.slug, row.line);
    case 'autoPull':
      return DESTINATION_ADDRESS.git;
    case 'cutOff':
      return cutOffAddress(row) ?? DESTINATION_ADDRESS.forYou;
  }
}
