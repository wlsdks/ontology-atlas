import { describe, expect, it } from 'vitest';

import { shippedRust, withoutComments } from '../../helpers/shipped-rust';

/**
 * Two transports may say that a call is the person's: the page's, and the menu bar panel's, whose
 * buttons the app draws itself. Each takes a mint of its own, given once for each process, so code
 * that ran earlier could take it and call as the person. The crate that defines a mint names it;
 * any other shipped file but the one below is refused, whatever it calls it.
 */
const TAKES_IT = {
  PageMint: 'src/transports/page.rs',
  PanelMint: 'src/transports/panel.rs',
} as const;
type Mint = keyof typeof TAKES_IT;
const MINTS = Object.keys(TAKES_IT) as Mint[];
const DEFINES_IT = ['crates/act-door/src/caller.rs', 'crates/act-door/src/lib.rs'];

/**
 * On the page a caller is made as a call of the window arrives. The panel's `answer` is a function of
 * the app, so who may name what holds it is a list too: the root, which hands it to the panel.
 */
const NAMES_THE_PANEL = ['src/transports/panel.rs', 'src/lib.rs'];

/** What the root lends the panel of it: where it is described, lent, and called for a press. */
const ANSWERS_FOR_THE_PERSON = ['src/app_shell/asks_of_tasks.rs', 'src/lib.rs', 'src/app_shell/tray/answering.rs'];
const LENT = /\banswers_for_the_person\b|\bAnswersForThePerson\b/;

/** What is wrong with who names or takes a mint in `files`. */
function offences(files: ReadonlyMap<string, string>): string[] {
  const found: string[] = [];
  for (const mint of MINTS) {
    let taken = 0;
    const takes = new RegExp(`\\b${mint}\\s*::\\s*take\\b`, 'g');
    for (const [file, source] of files) {
      const code = withoutComments(source);
      if (!new RegExp(`\\b${mint}\\b`).test(code)) continue;
      const takenHere = [...code.matchAll(takes)].length;
      if (file === TAKES_IT[mint]) taken += takenHere;
      else if (!DEFINES_IT.includes(file) || takenHere > 0) found.push(`${file} names ${mint}`);
    }
    if (taken !== 1) found.push(`${TAKES_IT[mint]} takes ${mint} ${taken} times`);
  }
  for (const [file, source] of files) {
    if (!NAMES_THE_PANEL.includes(file) && /\bPanelTransport\b|\btransports::panel\b/.test(withoutComments(source))) {
      found.push(`${file} can answer as the person`);
    }
    if (!ANSWERS_FOR_THE_PERSON.includes(file) && LENT.test(withoutComments(source))) {
      found.push(`${file} answers without a press of the panel`);
    }
  }
  return found.sort();
}

describe('the mints that make the person\'s caller', () => {
  const files = shippedRust();

  it('are each named by one transport alone, which takes it once', () => {
    expect(files.size, 'no Rust file read').toBeGreaterThan(500);
    for (const file of [...Object.values(TAKES_IT), ...DEFINES_IT]) expect(files.has(file), `${file} was not read`).toBe(true);
    expect(offences(files), 'only the page and the panel say a call is the person\'s: take a caller from your own transport').toEqual([]);
  });

  it.each(MINTS.flatMap((mint) => [
    ['another module of the app', mint, 'src/app_shell/tray.rs', `let mint = act_door::${mint}::take();`],
    ['a crate that links act-door', mint, 'crates/vault-edit/src/lib.rs', `use act_door::${mint};\nfn f() { ${mint}::take(); }`],
    ['a file that renames it', mint, 'src/app_shell/tray.rs', `use act_door::${mint} as Mint;\nfn f() { Mint::take(); }`],
    ['the crate that defines it', mint, 'crates/act-door/src/lib.rs', `pub use caller::${mint};\nfn f() { ${mint}::take(); }`],
    ['the other transport', mint, TAKES_IT[mint === 'PageMint' ? 'PanelMint' : 'PageMint'], `${files.get(TAKES_IT[mint === 'PageMint' ? 'PanelMint' : 'PageMint'])}\nuse act_door::${mint};`],
  ] as const))('refuses %s that takes %s', (_, mint, file, source) => {
    expect(offences(new Map([...files, [file, source]]))).toContain(`${file} names ${mint}`);
  });

  it.each([
    ['names it', 'use crate::transports::panel::PanelTransport;'],
    ['takes its module', 'use crate::transports::panel as answers;'],
  ])('refuses a file beside the root that %s', (_, source) => {
    expect(offences(new Map([...files, ['src/app_shell/notices.rs', source]]))).toEqual(['src/app_shell/notices.rs can answer as the person']);
  });

  it('knows the answer the root lends by its name, and refuses another file that uses it', () => {
    for (const file of ANSWERS_FOR_THE_PERSON) expect(LENT.test(withoutComments(files.get(file) ?? '')), file).toBe(true);
    const uses = 'fn f(app: &AppHandle) { (asks(app).answers_for_the_person)(id, Answer::AllowOnce); }';
    expect(offences(new Map([...files, ['src/app_shell/control_tower.rs', uses]]))).toEqual(['src/app_shell/control_tower.rs answers without a press of the panel']);
  });

  it.each(MINTS)('refuses a transport that takes %s a second time, or never', (mint) => {
    const own = files.get(TAKES_IT[mint]);
    expect(offences(new Map([...files, [TAKES_IT[mint], `${own}\nfn again() { ${mint}::take(); }`]]))).toEqual([`${TAKES_IT[mint]} takes ${mint} 2 times`]);
    expect(offences(new Map([...files, [TAKES_IT[mint], '']]))).toEqual([`${TAKES_IT[mint]} takes ${mint} 0 times`]);
  });
});
