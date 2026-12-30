import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A page of the browser tab in Work can be any page of the web. What keeps it from Atlas is how its view is
 * made: not by Tauri, with no bridge, and with every handler that refuses. A page that tries all of it is
 * `scripts/walk/hostile-page.mjs`; this holds the source it proved.
 */
const TAURI = path.resolve(import.meta.dirname, '../../../src-tauri');
const read = (file: string) => readFileSync(path.join(TAURI, file), 'utf8');
const rustFiles = (folder: string): string[] =>
  readdirSync(path.join(TAURI, folder), { recursive: true, encoding: 'utf8' })
    .filter((file) => file.endsWith('.rs'))
    .map((file) => path.join(folder, file));

describe('the web page of a browser tab', () => {
  const page = read('src/app_shell/web_tab/seated.rs');

  it('is given no way to call Atlas', () => {
    expect(page).toContain('WebViewBuilder::new()');
    expect(page).not.toMatch(/with_ipc_handler|with_(?:asynchronous_)?custom_protocol|with_initialization_script/);
  });

  it('is refused what a page can take, and keeps its data in memory alone', () => {
    expect(page).toContain('.with_incognito(true)');
    expect(page).toContain('.with_focused(false)');
    expect(page).toContain('.with_devtools(false)');
    expect(page).toContain('.with_navigation_handler(|url| may_go(&url))');
    expect(page).toContain('.with_permission_handler(|_| PermissionResponse::Deny)');
    expect(page).toMatch(/\.with_download_started_handler\([^)]*\{\s*wants_to_save\(url\);\s*false/);
  });

  it('takes no whole screen, opens no window and calls no other app, from its first load on', () => {
    const seat = read('src/app_shell/system_calls/macos/web_seat.rs');
    expect(seat).toContain('setElementFullscreenEnabled: false');
    expect(seat).toContain('setJavaScriptCanOpenWindowsAutomatically: false');
    expect(seat).toMatch(/numberWithBool\(false\)[^;]*;\s*let _: \(\) =\s*msg_send!\[[^;]*"allowsPictureInPictureMediaPlayback"/);
    expect(seat).toMatch(/_webViewDidRequestPointerLock:completionHandler:[^}]*Bool::NO/);
    expect(seat).toMatch(/if answer == GOES \{ GOES_WITHIN_THE_TAB \}/);
    expect(seat).toMatch(/fn wants_window\([^]*?\n {12}None\n {8}\}/);
    expect(page, 'an address given to the builder loads before all of that holds').not.toContain('.with_url');
    expect(page, 'the window handler of `wry` ends the program without a screen').not.toContain('with_new_window_req_handler');
  });

  it('gets no key it was not given: out of the window while hidden, and refused at once while shown', () => {
    const seat = read('src/app_shell/system_calls/macos/web_seat.rs');
    expect(seat).toMatch(/fn goes_out\([^]*?removeFromSuperview\(\);\n {4}\}/);
    expect(seat).toMatch(/== RESPONDER\) \{\s*acts\.seat\.guards_the_keyboard\(\);/);
    expect(page).toMatch(/let Some\(place\) = place else \{\s*page\.keyboard\.borrow_mut\(\)\.hides\(\);\s*seated\.goes_out\(\);/);
    expect(seat, 'a macOS without the unpublished name still has the guard').toMatch(/respondsToSelector\(sel!\(_setShouldSuppressFirstResponderChanges:\)\)/);
    expect(seat).toMatch(/fn wants_a_file\([^]*?seat\.window\(\)\.is_none\(\) \{\s*answers\.call\(\(std::ptr::null\(\),\)\);/);
    expect(page + seat, 'a hidden view still takes the keyboard for its page').not.toContain('setHidden');
  });

  it('shows no address that WebKit only waits for, and none with a name in front of its host', () => {
    expect(page).toContain('Some(address) if trouble.is_none() => to_show(address)');
    expect(page).toContain('_ => to_show(&self.asked.borrow())');
    expect(page).toContain('as_deref().map(to_show)');
  });

  it('is the only view made without Tauri, and Tauri makes none for the web', () => {
    const builders = rustFiles('src').filter((file) => /\bWebViewBuilder\b/.test(read(file)));
    expect(builders).toEqual(['src/app_shell/web_tab/seated.rs']);
    const manifest = read('Cargo.toml');
    expect(manifest, 'child webviews of Tauri could reach its own pages').not.toMatch(/^tauri = .*"unstable"/m);
    const capabilities = readdirSync(path.join(TAURI, 'capabilities')).map((file) => read(`capabilities/${file}`));
    for (const capability of capabilities) expect(JSON.parse(capability)).not.toHaveProperty('remote');
  });

  it('may go to a page without a certificate, while a CSP and one list of its own pages hold Atlas\'s own view', () => {
    const plist = read('Info.plist');
    expect(plist).toMatch(/<key>NSAppTransportSecurity<\/key>\s*<dict>\s*<key>NSAllowsArbitraryLoadsInWebContent<\/key>\s*<true\/>\s*<\/dict>/);
    expect(plist).not.toContain('<key>NSAllowsArbitraryLoads</key>');
    // The key speaks of every web view, so what holds the other one is asked here too.
    const { csp } = (JSON.parse(read('tauri.conf.json')) as { app: { security: { csp: Record<string, string> } } }).app.security;
    expect(csp['connect-src']).toBe("'self' ipc: http://ipc.localhost");
    expect(Object.values(csp).join(' ').replaceAll('http://ipc.localhost', '')).not.toMatch(/\bhttp:/);
    expect(read('src/lib.rs')).toContain('own_pages');
  });

  it('writes no address to a log', () => {
    for (const file of ['src/app_shell/web_tab.rs', 'src/app_shell/web_tab/seated.rs', 'src/app_shell/web_tab/own_browser.rs', 'src/app_shell/system_calls/macos/web_seat.rs']) {
      expect(read(file).match(/log::\w+!\([^;]*(?:url|address)[^;]*;/g), file).toBeNull();
    }
  });
});
