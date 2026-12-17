/** A folder of the odd files a vault meets, as `[path, content]`, for `write-golden.mjs`. */

const note = (frontmatter, body = '') => `---\n${frontmatter}\n---\n${body}`;
/** Twelve folders is the deepest a walk enters. */
const deep = (folders) => Array.from({ length: folders }, (_, at) => `d${at}`).join('/');

export function edgeCaseFiles() {
  return [
    ['README.md', '# Vault\n\nNo frontmatter here.\n'],
    ['store.md', note('kind: project\nslug: " Store "\ntitle: Store\ncapabilities: [checkout]\nelements: [src/cart/index.ts]\nposition: { x: 1, y: 2 }', '# Store\n\nSells things to people who want them.\n\n## Uncertainty\n\n- Not mapped yet: 2 of 9 areas, 14 of 120 abilities.\n')],
    ['second.md', note('kind: project\ncontains: [domains/pay, checkout]\nstartedAt: 2026-01-02', 'A second project that holds some of the same things.\n')],
    // Two notes of one kind and one last name: the later keeps its whole path as its id.
    ['capabilities/checkout.md', note('kind: capability\ntitle: Checkout (cart to receipt)\ndomain: pay\nrelates: [domains/pay, nowhere]\nrelation_notes:\n  domains/pay: it moves money', 'Reads src/pay.ts:L10-L12 and takes the cart to a paid receipt for the person.\n')],
    ['capabilities/nested/checkout.md', note('kind: capability\ndomain: domains/pay\ndepends_on: [checkout, capabilities/checkout]\ndependencies: [capabilities/checkout]')],
    ['capabilities/checkout-fs.md', note('kind: capability\nslug: checkout-alias\nbroader: [checkout-alias, capabilities/unknown one]')],
    ['domains/pay.md', note('kind: domain\ntitle: \u{ACB0}\u{C81C}\ndisplay_en: Payments\ncapabilities: [checkout-alias, \u{D658}\u{BD88}, "Refund Money!"]\nelements: [src/features/user-auth/index.ts, "  "]')],
    ['domains/empty-ref.md', note('kind: domain\ndomains: ["???", pay]\ncontains: ["!!!"]\nrelates: ["!!!"]\ndescribes: [documents/guide, loose name]')],
    ['elements/src-cart-index-ts.md', note('kind: element\ntitle: src/cart/index.ts\npath: src/cart/index.ts', 'Holds the cart.\n')],
    ['documents/guide.md', note('kind: document\ndescribes: [domains/pay, checkout]', '[Pay](../domains/pay.md) [[domains/pay|Pay]] [[guide]] [self](guide.md)\n')],
    // A note and a folder of one name are one row of the tree.
    ['topic.md', note('title: Topic', 'See [[topic/inside]].\n')],
    ['topic/inside.md', 'Back to [[topic]].\n'],
    ['topic/deeper/one.md', '# One\n'],
    ['sources/plan.PDF', 'pdf'],
    ['sources/notes.md', '# Not a note of the vault\n'],
    ['sources/no-extension', 'x'],
    ['sources/.hidden', 'x'],
    ['assets/Logo.PNG', 'png'],
    ['assets/photo.jpeg', 'jpeg'],
    ['assets/clip.mp4', 'not listed'],
    ['src/code.ts', 'export {};\n'],
    ['out/kept.md', '# A note in a build folder\n'],
    ['dist/only-code.js', '1\n'],
    ['node_modules/pkg/readme.md', '# Not read\n'],
    ['cache/CACHEDIR.TAG', 'Signature: 8a477f597d28d172789f06886806bc55\n'],
    ['cache/note.md', '# Not read\n'],
    ['.hidden/note.md', '# Not read\n'],
    ['.secret.md', '# Not read\n'],
    [`${deep(12)}/deepest.md`, '# Read\n'],
    [`${deep(13)}/too-deep.md`, '# Not read\n'],
    ['\u{ACB0}\u{C81C}/\u{D658}\u{BD88} \u{C815}\u{CC45}.md'.normalize('NFD'), note('kind: capability\ntitle: \u{D658}\u{BD88} \u{C815}\u{CC45}'.normalize('NFC'), '\u{C601}\u{C218}\u{C99D}\u{C774} \u{C788}\u{C73C}\u{BA74} \u{C774}\u{B808} \u{C548}\u{C5D0} \u{B3C8}\u{C744} \u{B3CC}\u{B824}\u{C900}\u{B2E4}.\n')],
    ['\u{ACB0}\u{C81C}/\u{CC38}\u{C870}.md', note('relates: [\u{ACB0}\u{C81C}/\u{D658}\u{BD88} \u{C815}\u{CC45}]', '[[\u{ACB0}\u{C81C}/\u{D658}\u{BD88} \u{C815}\u{CC45}]]\n')],
    ['not-utf8.md', Buffer.concat([Buffer.from('---\nkind: element\ntitle: caf'), Buffer.from([0xe9]), Buffer.from('\n---\nbytes '), Buffer.from([0xff, 0xc3, 0x28]), Buffer.from(' here\n')])],
    ['empty.md', ''],
    ['unclosed.md', '---\nkind: domain\ntitle: never closed\n\nbody?\n'],
    ['crlf.md', note('kind: element\ntitle: Windows', '# Windows\r\n\r\nWritten on Windows\r\nwith two lines.\r\n').replace(/(?<!\r)\n/g, '\r\n')],
    ['case.MD', '# An upper-case extension\n'],
    ['Zebra.md', ''], ['apple.md', ''], ['Äpfel.md', ''], ['apple-2.md', ''], ['apple 2.md', ''], ['apple_2.md', ''], ['\u{AC00}\u{B098}.md', ''], ['\u{3131}.md', ''], ['\u{6F22}\u{5B57}.md', ''], ['10.md', ''], ['9.md', ''],
    ['\u{C0C1}\u{D0DC} (\u{CD08}\u{C548}).md', note('tags: "\u{CD08}\u{C548} \u{AC80}\u{D1A0}  \u{C911}"')],
    ['tagged.md', note('tags: [Z, a, \u{AC00}, a]')],
    ['numbers.md', note('kind: 7\ntitle: 12\ntags: [1, two]\nrank: 1e3\nratio: -0.5\nflag: true\nmap: { a: 1, b: two, c: false }\n10: ten\n2: two')],
    ['excerpt-project.md', note('kind: project', 'A **bold** _claim_ with `a_b_c` and [a link](x.md), __init__ and _private names | split, that goes on long enough to be cut somewhere near three hundred and twenty characters so the excerpt rule has to find a space to stop at, which it does by looking back from the limit to the last space it passed on the way there, unless none is near.\n')],
  ];
}
