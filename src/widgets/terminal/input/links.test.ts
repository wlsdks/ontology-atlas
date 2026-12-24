import { describe, expect, it, vi } from 'vitest';

const invoke = vi.hoisted(() => vi.fn(async () => undefined));
const addon = vi.hoisted(() => ({ activate: (_event: unknown, _address: string) => {}, pattern: /x/ }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => invoke }));
vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: class {
    constructor(activate: typeof addon.activate, { urlRegex }: { urlRegex: RegExp }) {
      Object.assign(addon, { activate, pattern: urlRegex });
    }
  },
}));

import type { Terminal } from '@xterm/xterm';

import { attachLinks } from './links';

const terminal = { options: {}, loadAddon() {} } as unknown as Terminal;
attachLinks(terminal);

describe('attachLinks', () => {
  it.each([
    ['see https://example.com/a?b=1.', 'https://example.com/a?b=1'],
    ['https://example.com에서 받으세요', 'https://example.com'],
    ['https://example.com/a?b=1에서 보세요', 'https://example.com/a?b=1'],
    ['https://example.com/ 여기', 'https://example.com/'],
    ['http://localhost:3000/ko/위키 열림', 'http://localhost:3000/ko/위키'],
    ['(http://[::1]:8080/x)', 'http://[::1]:8080/x'],
    ['file:///etc/passwd javascript:alert(1)', undefined],
  ])('finds the web address in %s', (line, address) => {
    expect(addon.pattern.exec(line)?.[0]).toBe(address);
  });

  it('opens a web link with Command and a click, and nothing else', () => {
    const command = { metaKey: true } as MouseEvent;
    const plain = { metaKey: false } as MouseEvent;
    addon.activate(plain, 'https://example.com');
    for (const address of ['file:///etc/passwd', 'vscode://open', 'javascript:alert(1)']) {
      terminal.options.linkHandler?.activate(command, address, {} as never);
      addon.activate(command, address);
    }
    expect(invoke).not.toHaveBeenCalled();
    terminal.options.linkHandler?.activate(command, 'https://example.com', {} as never);
    expect(invoke).toHaveBeenCalledExactlyOnceWith('open_external_url', { url: 'https://example.com' });
  });
});
