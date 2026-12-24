import { WebLinksAddon } from '@xterm/addon-web-links';
import type { IDisposable, Terminal } from '@xterm/xterm';

import { nativeInvoke } from '@/shared/lib/desktop-shell/native-invoke';
import { isExternalHttpUrl } from '@/shared/lib/desktop-shell/tauri-external-link';

/**
 * A web address in the output. A Korean particle follows a Latin letter or a digit directly, so Hangul there
 * ends the address; after a slash or another mark it is part of it.
 */
const WEB_ADDRESS =
  /https?:\/\/(?:[\w.~-]+|\[[\da-f:]+\])(?::\d+)?(?:[/?#](?:(?!(?<=[a-z\d])[가-힣])[^\s"'!*(){}|\\^<>`])*(?<![":,.?[\]~]))?/i;

/** Command with a click opens a web link in the browser; any other scheme opens nothing. */
function openWebLink(event: MouseEvent, address: string) {
  if (!event.metaKey || !isExternalHttpUrl(address)) return;
  void nativeInvoke()?.('open_external_url', { url: address });
}

/** Links written in the output and links a program names with OSC 8. A plain click stays the program's. */
export function attachLinks(terminal: Terminal): IDisposable {
  terminal.options.linkHandler = { activate: openWebLink, allowNonHttpProtocols: false };
  const links = new WebLinksAddon(openWebLink, { urlRegex: WEB_ADDRESS });
  terminal.loadAddon(links);
  return links;
}
