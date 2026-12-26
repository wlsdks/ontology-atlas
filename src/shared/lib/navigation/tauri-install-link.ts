import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';
import { deadline } from '@/shared/lib/scheduling/delays';

/**
 * Rust's word that the address of a pressed "Add to Atlas" link, or of a line pressed in the menu bar's
 * panel, is waiting (`src-tauri/src/app_shell/deep_link.rs`).
 */
const INSTALL_LINK_EVENT = 'install-link-waiting';

/** Settles once the link kept while no page was up has been asked for and, if there was one, opened. */
let firstAskAnswered: () => void = () => undefined;
const firstAsk = new Promise<void>((resolve) => {
  firstAskAnswered = resolve;
});
/** The ask is answered from Rust's memory; past this the arrival stops waiting for it. */
const FIRST_ASK_LIMIT_MS = 2_000;

/**
 * Resolves once a waiting "Add to Atlas" link has been taken and its address is on its way, so the
 * map's launch arrival can tell a person who came for the link from one who came back to the map.
 */
export function installLinkAskedAtLaunch(): Promise<void> {
  if (!nativeInvoke()) return Promise.resolve();
  return new Promise((resolve) => {
    const stop = deadline(resolve, FIRST_ASK_LIMIT_MS);
    void firstAsk.then(() => {
      stop();
      resolve();
    });
  });
}

/**
 * Hands `open` the address of every "Add to Atlas" link pressed, as text without the language, first
 * the one Rust kept while no page was up. The address is always asked for, never carried by the
 * event, so a page that was not listening when a link came still gets it. Returns the detach.
 */
export function followInstallLinks(open: (address: string) => void): () => void {
  const invoke = nativeInvoke();
  if (!invoke) return () => undefined;
  let stopped = false;
  let unlisten: () => void = () => undefined;
  const takeWaiting = async () => {
    const address = await invoke<string | null>('take_install_link').catch((error: unknown) => {
      reportWebviewError('unhandledrejection', error);
      return null;
    });
    // Taken means gone from Rust, so it is opened even when the listener has just been detached.
    if (address) open(address);
  };
  const start = async () => {
    const { listen } = await import('@tauri-apps/api/event');
    const detach = await listen(INSTALL_LINK_EVENT, () => void takeWaiting());
    if (stopped) {
      detach();
      return;
    }
    unlisten = detach;
    // After the listener stands, so a link that comes now is heard or found, never missed between.
    await takeWaiting();
  };
  void start().finally(() => firstAskAnswered());
  return () => {
    stopped = true;
    unlisten();
  };
}
