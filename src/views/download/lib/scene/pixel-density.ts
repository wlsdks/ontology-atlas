/** Tells when the window has moved to a screen of another pixel density, which changes no element's size. */
export function watchPixelDensity(changed: () => void): () => void {
  let query: MediaQueryList;
  const moved = () => {
    watch();
    changed();
  };
  const watch = () => {
    query = matchMedia(`(resolution: ${devicePixelRatio}dppx)`);
    query.addEventListener('change', moved, { once: true });
  };
  watch();
  return () => query.removeEventListener('change', moved);
}
