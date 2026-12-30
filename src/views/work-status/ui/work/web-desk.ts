import { webTabLink } from '@/shared/lib/web-tab/tauri-web-tab';
import { createWebTabs } from '@/shared/lib/web-tab/web-tabs';

/** The browser tabs beside the terminals. What brings a terminal to the front takes them from it (`desk.ts`). */
export const webTabs = createWebTabs(webTabLink);

/** The places they stand in. */
export const ofTask = (id: string) => `task ${id}`;
export const ofProject = (path: string) => `project ${path}`;
