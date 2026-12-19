import { isLoopbackAuthority } from '@/shared/lib/llm-connection/loopback';

export interface ConnectorAddress {
  /** The host a connection opens, as the URL parser reads it: letters outside ASCII in their `xn--` form. */
  host: string;
  /** What is written is another name or number than `host`, so the text alone does not say where it goes. */
  hostDiffersFromWritten: boolean;
  /** A user name or password stands before the host. */
  hasUserInfo: boolean;
  /** `http://` to another computer: neither end is proven and anyone on the way can read it. */
  unencrypted: boolean;
}

const DEFAULT_PORT: Readonly<Record<string, RegExp>> = { 'http:': /:0*80$/, 'https:': /:0*443$/ };

/** What stands between `//` and the path, as typed. Empty where the slashes are not the plain two. */
function writtenAuthority(url: string): string {
  return /^https?:\/\/([^/\\?#]*)/i.exec(url)?.[1] ?? '';
}

/** Where an `http(s)` address really goes; `null` when it is not one a connection can be opened to. */
export function readConnectorAddress(raw: string): ConnectorAddress | null {
  const written = raw.trim();
  if (!/^https?:\/\//i.test(written)) return null;
  let url: URL;
  try {
    url = new URL(written);
  } catch {
    return null;
  }
  const authority = writtenAuthority(written);
  const writtenHost = authority.slice(authority.lastIndexOf('@') + 1).replace(DEFAULT_PORT[url.protocol], '');
  return {
    host: url.host,
    hostDiffersFromWritten: writtenHost.toLowerCase() !== url.host,
    hasUserInfo: authority.includes('@') || url.username !== '' || url.password !== '',
    unencrypted: url.protocol === 'http:' && !isLoopbackAuthority(url.host),
  };
}
