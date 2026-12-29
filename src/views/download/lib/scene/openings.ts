/** What `/download` opens on: four drawn scenes and the app's own window. A visit gets one of them; the first is the page's without scripts. */
export const OPENINGS = ['map', 'receipt', 'word', 'window', 'compass'] as const;
export type Opening = (typeof OPENINGS)[number];
/** The opening made of pictures of the app, which needs no scene. */
export const WINDOW_OPENING = 'window' satisfies Opening;
export type DrawnOpening = Exclude<Opening, typeof WINDOW_OPENING>;
export const SERVED_OPENING: Opening = OPENINGS[0];

/** The last opening this browser saw, so that the next visit shows another. It never leaves the browser. */
const LAST_SEEN_KEY = 'atlas.site.opening';

/** Too narrow for a drawn scene, whose labels would stand on the page's words; `opening.module.css` folds at the same width. */
const PHONE = '(width < 48rem)';

/** Self-contained, because its source runs in the page before the first paint (`openingScript`). */
function choose(openings: readonly string[], key: string, phone: string, onPhone: string): void {
  const root = document.documentElement;
  const asked = new URLSearchParams(location.search).get('scene') ?? '';
  let last: string | null = null;
  try {
    last = localStorage.getItem(key);
  } catch {
    // A browser that keeps nothing still gets a scene; it may see the same one twice.
  }
  // From this page in another language, whose link keeps the address's `scene`: the reader wants the sentence they were reading, not another one.
  const [from = ''] = document.referrer.split(/[?#]/);
  const inOtherWords = from.startsWith(`${location.origin}/`) && from.endsWith('/download/') && from !== location.origin + location.pathname;
  const others = openings.filter((name) => name !== last);
  const chosen = matchMedia(phone).matches ? onPhone : inOtherWords && last && openings.includes(last) ? last : openings.includes(asked) ? asked : others[Math.floor(Math.random() * others.length)]!;
  root.dataset.opening = chosen;
  try {
    localStorage.setItem(key, chosen);
  } catch {
    // As above.
  }
}

/** Chooses the opening while the page is read, so no other one is ever painted first. */
export const openingScript = (): string => `(${choose.toString()})(${JSON.stringify(OPENINGS)},${JSON.stringify(LAST_SEEN_KEY)},${JSON.stringify(PHONE)},${JSON.stringify(WINDOW_OPENING)})`;

const isOpening = (name: string | undefined): name is Opening => (OPENINGS as readonly (string | undefined)[]).includes(name);

/** The opening the page stands on; a page whose script did not run chooses here. */
export function currentOpening(): Opening {
  const root = document.documentElement;
  if (!isOpening(root.dataset.opening)) choose(OPENINGS, LAST_SEEN_KEY, PHONE, WINDOW_OPENING);
  return isOpening(root.dataset.opening) ? root.dataset.opening : SERVED_OPENING;
}

const watchers = new Set<() => void>();

/** Tells when another opening is chosen by hand, or because the window became as narrow as a phone. */
export function watchOpening(changed: () => void): () => void {
  const phone = matchMedia(PHONE);
  const narrowed = () => {
    if (!phone.matches) return;
    document.documentElement.dataset.opening = WINDOW_OPENING;
    changed();
  };
  phone.addEventListener('change', narrowed);
  watchers.add(changed);
  return () => {
    phone.removeEventListener('change', narrowed);
    watchers.delete(changed);
  };
}

/** The opening after this one, in the listed order, kept as the one last seen. */
export function nextOpening(from: Opening): Opening {
  const next = OPENINGS[(OPENINGS.indexOf(from) + 1) % OPENINGS.length]!;
  document.documentElement.dataset.opening = next;
  try {
    localStorage.setItem(LAST_SEEN_KEY, next);
  } catch {
    // Only the next visit's choice is lost.
  }
  for (const changed of watchers) changed();
  return next;
}
