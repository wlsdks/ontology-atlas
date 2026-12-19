import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { reportWebviewError } from '@/shared/lib/failures/report-webview-error';

/** Rust's word that a pressed "Add to Atlas" link is waiting (`src-tauri/src/app_shell/deep_link.rs`). */
const INSTALL_LINK_EVENT = 'install-link-waiting';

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
  void start();
  return () => {
    stopped = true;
    unlisten();
  };
}
