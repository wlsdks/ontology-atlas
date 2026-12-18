import type { Page } from "@playwright/test";

import { synthFolderOfAddress, type SynthFolder } from "../helpers/synth-folder";

/**
 * The folder the faked runtime serves instead of its own while the document's address carries
 * `?synth=<concepts>` (`synthFolderOfAddress` reads the keys). The app knows nothing of it: it opens
 * a folder of notes, and its own Rust code reads them.
 */
export interface FakeSynthFolderWindow {
  /** The folder the address asks for, once made; `null` when it asks for none. */
  __synthFolder: Promise<SynthFolder> | null;
}

const served = new WeakSet<Page>();

/** Does nothing for a page it already serves: a spec may install the runtime again over a suite's own. */
export async function serveFakeSynthFolder(page: Page): Promise<void> {
  if (served.has(page)) return;
  served.add(page);
  await page.exposeFunction("__askSynthFolder", synthFolderOfAddress);
  await page.addInitScript(() => {
    const host = window as unknown as FakeSynthFolderWindow & { __askSynthFolder(search: string): Promise<SynthFolder> };
    const { search } = window.location;
    host.__synthFolder = new URLSearchParams(search).has("synth") ? host.__askSynthFolder(search) : null;
  });
}
