import { describe, expect, it, vi } from 'vitest';

const kept = vi.hoisted(() => new Map<string, unknown>());
vi.mock('@/shared/lib/vault-folder/idb-kv', () => ({
  DB_NAME: 'demo-kv',
  idbGet: async (key: string) => kept.get(key),
  idbSet: async (key: string, value: unknown) => void kept.set(key, value),
  idbDel: async (key: string) => void kept.delete(key),
  idbRewriteAll: async () => undefined,
}));

import { arrived, control, folderAt, press, settled, shown, startApp, until, write } from '../../../tests/helpers/whole-app';

const note = (uid: number, head: string, body: string) => `---\nuid: 00000000-0000-4000-8000-00000000000${uid}\n${head}\n---\n\n${body}\n`;

/** One folder's files, with `word` in every title and sentence, so a line says which folder and which edit it is from. */
const shop = (word: string): Record<string, string> => ({
  'shop.md': note(1, `kind: project\ntitle: Shop ${word}\nslug: shop\ndomains: [pay]`, `Sells ${word} goods.`),
  'domains/pay.md': note(2, `kind: domain\ntitle: Pay ${word}\nslug: pay\ncapabilities: [charge, refund]`, `Takes ${word} money.`),
  'capabilities/charge.md': note(3, `kind: capability\ntitle: Charge ${word}\nslug: charge\ndepends_on: [refund]`, `Charges a ${word} card.`),
  'capabilities/refund.md': note(4, `kind: capability\ntitle: Refund ${word}\nslug: refund`, `Returns ${word} money.\n\n## Uncertainty\n\n- Is ${word} tax returned?`),
  'notes/plan.md': `# Plan ${word}\n\nA ${word} plan.\n`,
  'sources/rates.md': `# Rates ${word}\n\nThe ${word} rate is 1.\n\n## Cards ${word}\n\nCards cost 2.\n`,
  'wiki/rates.md': `---\ntitle: Rates ${word}\nsources:\n  - sources/rates.md\nstatus: reviewed\nsummary: ${word} rates.\n---\n\n## Summary\n\nThe ${word} rates. [[src:sources/rates.md#l3]]\n`,
});

/** The folder after another program worked in it: every text says something else, one concept is new and one relation is gone. */
const edited = (word: string): Record<string, string> => ({
  ...shop(word),
  'domains/pay.md': note(2, `kind: domain\ntitle: Pay ${word}\nslug: pay\ncapabilities: [charge, refund, invoice]`, `Takes ${word} money.`),
  'capabilities/charge.md': note(3, `kind: capability\ntitle: Charge ${word}\nslug: charge\ndepends_on: [invoice]`, `Charges a ${word} card.`),
  'capabilities/invoice.md': note(5, `kind: capability\ntitle: Invoice ${word}\nslug: invoice`, `Writes a ${word} invoice.`),
});

interface Place {
  where: string;
  address: string;
  /** The controls the person pressed there. */
  presses?: readonly RegExp[];
  /** What the person asked the agent there, and its answer. */
  said?: [question: string, answer: string];
  /** The rail's tile that leads back here; without one the person goes back in history. */
  tile?: RegExp;
  /** Leaving closes what was pressed open; the person opens it again on their return. */
  closesOnLeaving?: true;
}

const PLACES: readonly Place[] = [
  { where: 'the map', address: '/en/topology/', tile: /^Map/ },
  { where: 'a concept on the map', address: '/en/topology/?p=capabilities/charge', tile: /^Map/ },
  { where: 'a domain on the map', address: '/en/topology/?p=domains/pay', tile: /^Map/ },
  { where: 'the details of a concept', address: '/en/topology/?p=capabilities/charge', presses: [/^Details/], tile: /^Map/, closesOnLeaving: true },
  { where: 'a conversation beside the map', address: '/en/topology/', presses: [/^Agent$/], said: ['What takes money?', 'A charge does.'], tile: /^Map/, closesOnLeaving: true },
  { where: 'the overview', address: '/en/projects/' },
  { where: 'a project', address: '/en/project/fallback/?slug=shop' },
  { where: 'an unknown', address: '/en/unknowns/', tile: /^Unknowns/ },
  { where: 'the wiki', address: '/en/library/', tile: /^Wiki/ },
  { where: 'a wiki page', address: '/en/library/', presses: [/Rates/], tile: /^Wiki/, closesOnLeaving: true },
  { where: 'a source', address: '/en/library/?tab=sources', presses: [/^sources Directly/, /^(?!MD).*rates\.md/], closesOnLeaving: true },
  { where: 'a document', address: '/en/docs/?slug=capabilities/charge' },
  { where: 'a document being edited', address: '/en/docs/?slug=capabilities/charge', presses: [/^Edit/], closesOnLeaving: true },
];

/**
 * What a place loses today. The agent tells a conversation again before it answers `session/load`, and the
 * chat takes no update until that answer names the conversation, so its words never come back on the screen.
 * The change that shows them deletes the line.
 */
const LOST_TODAY: Readonly<Record<string, readonly string[]>> = {
  'a conversation beside the map': ['missing: What takes money?', 'missing: A charge does.'],
};

const ANOTHER_FOLDER = '/Users/probe/0/store';

let opened = 0;
/** The app started at `place` in a folder of its own holding `files`. */
async function at(place: Place, files: Record<string, string>) {
  opened += 1;
  const root = `/Users/probe/${opened}/shop`;
  const folder = folderAt(root, files);
  folderAt(ANOTHER_FOLDER, shop('omega'));
  const app = await startApp(kept, root, place.address);
  for (const name of place.presses ?? []) press(await arrived(name));
  if (place.said) {
    const [question, answer] = place.said;
    await until(() => document.querySelector('[data-acp-status="ready"]') !== null, 8000);
    await settled(shown, 60);
    write(question);
    press(control(/^Send/));
    await until(() => folder.agent.prompting, 8000);
    folder.agent.answer(answer);
    await until(() => shown().includes(answer));
  }
  const read = () => shown().map((line) => line.replaceAll(`~/${opened}/`, '~/').replaceAll(root, '/shop').replace(/\d+ seconds? ago|just now/g, 'now'));
  return { folder, app, read };
}

/** What the screen no longer says, and what it still says in words that are gone from the folder. News about a change may stand beside both. */
function behind(now: readonly string[], expected: readonly string[], gone: RegExp) {
  return [
    ...expected.filter((line) => !now.includes(line)).map((line) => `missing: ${line}`),
    ...now.filter((line) => gone.test(line)).map((line) => `of before: ${line}`),
  ];
}

describe('every screen keeps up with the folder', () => {
  it.each(PLACES)('at $where', async (place) => {
    const anew = await at(place, edited('beta'));
    const expected = await settled(anew.read);
    expect(expected.join('\n'), 'the app started anew').toContain(place.said?.[1] ?? 'beta');

    const { folder, app, read } = await at(place, shop('alpha'));
    const first = place.said?.[1] ?? 'alpha';
    await until(() => read().some((line) => line.includes(first)));
    expect((await settled(read, 60)).join('\n'), 'the folder as it was first').toContain(first);
    const still = (told = expected) => behind(read(), told, /alpha/);
    folder.writeFiles(edited('beta'));
    await until(() => still().length === 0);
    expect.soft(still(), 'after another program edited the folder, against the app started anew').toEqual([]);

    await app.goTo('/en/agents/');
    if (place.tile) await app.goTo(control(place.tile).getAttribute('href')!);
    else await app.back();
    if (place.closesOnLeaving) for (const name of place.presses!) press(await arrived(name));
    // An agent tells a conversation again by its words alone, without the marks of the turn that made them.
    const lost = LOST_TODAY[place.where] ?? [];
    await until(() => still(place.said).join() === lost.join());
    expect.soft(still(place.said), 'back from another screen').toEqual(lost);

    press(await arrived(/Choose a different folder/));
    press(await arrived(/^Open store/));
    const ofTheOther = () => read().filter((line) => /alpha|beta/.test(line));
    await until(() => ofTheOther().length === 0 && read().some((line) => line === 'store'));
    await settled(read, 60);
    expect(read(), 'the other folder is open').toContain('store');
    expect.soft(ofTheOther(), 'after another folder was opened').toEqual([]);
  });
});
