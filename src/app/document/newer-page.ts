/** The version this tab has already left once, so that a server answering with it again cannot send the tab round. */
const LEFT_KEY = 'atlas.site.left';

/**
 * Self-contained, because its source runs in the page before its files are asked for (`newerPageScript`).
 *
 * A browser may keep a page for ten minutes, and a release takes the files of the version before away: a
 * page kept from then asks for files that are gone and would stand without its picture, or without its code.
 */
function leaveWhenFilesAreGone(key: string): void {
  let isAsking = false;
  const leave = async () => {
    if (isAsking) return;
    isAsking = true;
    try {
      const entry = document.querySelector('script[type="module"][src]')!.getAttribute('src')!;
      // Past the browser's own copy, which this also renews.
      const answer = await fetch(location.pathname, { cache: 'reload' });
      const isNewer = answer.ok && !(await answer.text()).includes(entry);
      if (isNewer && sessionStorage.getItem(key) !== entry) {
        sessionStorage.setItem(key, entry);
        location.reload();
      }
    } catch {
      // No network, or a browser that keeps nothing: the page stays as it is.
    }
    isAsking = false;
  };
  const isOurs = (address: string) => address.startsWith(`${location.origin}/assets/`);
  addEventListener('error', ({ target }) => isOurs(target instanceof HTMLScriptElement ? target.src : target instanceof HTMLLinkElement ? target.href : '') && void leave(), true);
  // A stylesheet stands above this script and may have failed before it ran.
  addEventListener('DOMContentLoaded', () => [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].some(({ href, sheet }) => !sheet && isOurs(href)) && void leave());
}

/** The script that fetches the page again when the files it names are gone and a newer one stands. */
export const newerPageScript = (): string => `(${leaveWhenFilesAreGone.toString()})(${JSON.stringify(LEFT_KEY)})`;
