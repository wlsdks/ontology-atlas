import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';

/**
 * Opens links pointing outside the app: the Tauri WebView opens no new window for `<a
 * target="_blank">`, so the click is intercepted in one place. Outside Tauri it is never installed.
 */

/** Can the app open this URL? Same rule as `is_openable_url` on the Rust side. */
export function isExternalHttpUrl(href: string): boolean {
  const value = href.trim().toLowerCase();
  return (
    (value.startsWith('https://') || value.startsWith('http://')) && !/\s/.test(href)
  );
}

/**
 * Intercepts clicks on outbound links and hands them to the OS; returns a detach function. Listens in
 * the capture phase so it sees the click first even when another handler would swallow it.
 */
export function installExternalLinkOpener(doc: Document = document): () => void {
  const invoke = nativeInvoke();
  if (!invoke) return () => undefined;

  const onClick = (event: MouseEvent) => {
    // Leave modifier combinations meaning "new tab/window" alone — that is the
    // user following browser convention, and in the app the result is the same.
    if (event.defaultPrevented || event.button !== 0) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    const anchor = target.closest('a[href]');
    if (!(anchor instanceof HTMLAnchorElement)) return;

    const href = anchor.getAttribute('href') ?? '';
    if (!isExternalHttpUrl(href)) return;

    event.preventDefault();
    void invoke('open_external_url', { url: href }).catch(() => {
      // A failure to open must not halt the app; do nothing.
    });
  };

  doc.addEventListener('click', onClick, true);
  return () => doc.removeEventListener('click', onClick, true);
}
