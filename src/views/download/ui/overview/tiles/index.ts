import type { Tile } from '../scenes/shared/tile';
import { account } from './account';
import { chat } from './chat';
import { computer } from './computer';
import { git } from './git';
import { harness } from './harness';
import { menubar } from './menu-bar';
import { projects } from './projects';
import { wiki } from './wiki';
import { turn } from './your-turn';

/** The nine small scenes, in the order the page shows them. */
export const tiles: readonly Tile[] = [menubar, turn, account, git, chat, wiki, harness, computer, projects];
