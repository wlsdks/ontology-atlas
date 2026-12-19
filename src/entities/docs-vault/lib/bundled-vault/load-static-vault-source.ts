import { bundledVaultManifest } from './bundled-manifest';
import { withSampleOverlay, type SampleOverlay } from './sample-overlay';
import type { StaticVaultSource } from './static-vault-source';
import { sleep } from '@/shared/lib/scheduling/sleep';

/**
 * The bundled sample arrives at run time: fetched with `import()` when the installed app's door opens
 * it as the example, so no other screen ships its JSON. A locale with an
 * overlay (`samples/storefront/ko/`) fetches it beside the English files and reads its translated
 * documents. Build-time callers and `/download` keep the synchronous `resolveStaticVaultSource`.
 */
type LoadableSample = 'storefront';

/** The locales whose overlay the build writes; any other locale reads the English sample. */
const OVERLAYS: Record<string, () => Promise<{ default: unknown }>> = {
  ko: () => import('../../data/sample-storefront.ko.json'),
};

/** One cache entry per sample and the overlay it reads (`storefront:en`, `storefront:ko`). */
type SampleKey = `${LoadableSample}:${string}`;

/** The locale whose files a reader of `locale` gets: its own overlay, or the English sample. */
function overlayLocale(locale: string): string {
  return Object.hasOwn(OVERLAYS, locale) ? locale : 'en';
}

function sampleKey(source: LoadableSample, locale: string): SampleKey {
  return `${source}:${overlayLocale(locale)}`;
}

const loaded = new Map<SampleKey, StaticVaultSource>();
const inflight = new Map<SampleKey, Promise<StaticVaultSource | null>>();
const failed = new Set<SampleKey>();

// The build fixes the JSON's schema, so the adapter casts it once.
async function importSource(locale: string): Promise<StaticVaultSource> {
  const overlay = Object.hasOwn(OVERLAYS, locale) ? OVERLAYS[locale] : null;
  const [manifest, content, translated] = await Promise.all([
    import('../../data/sample-storefront.manifest.json'),
    import('../../data/sample-storefront.content.json'),
    overlay ? overlay() : null,
  ]);
  const english: StaticVaultSource = {
    source: 'storefront',
    manifest: bundledVaultManifest(manifest.default),
    content: content.default as Record<string, string>,
  };
  return translated ? withSampleOverlay(english, translated.default as SampleOverlay) : english;
}

const RETRY_DELAY_MS = 300;

async function importWithRetry(locale: string): Promise<StaticVaultSource> {
  try {
    return await importSource(locale);
  } catch {
    // A chunk that failed once is often a dropped connection; one more try before saying so.
    await sleep(RETRY_DELAY_MS);
    return importSource(locale);
  }
}

/**
 * Starts the import once per sample. The promise never rejects: it resolves to the sample, or to
 * null after the failure is recorded, so a waiting screen wakes either way.
 */
export function loadStaticVaultSource(source: LoadableSample, locale = 'en'): Promise<StaticVaultSource | null> {
  const key = sampleKey(source, locale);
  const ready = loaded.get(key);
  if (ready) return Promise.resolve(ready);
  if (failed.has(key)) return Promise.resolve(null);
  let pending = inflight.get(key);
  if (!pending) {
    pending = importWithRetry(overlayLocale(locale)).then(
      (value) => {
        loaded.set(key, value);
        inflight.delete(key);
        return value;
      },
      () => {
        failed.add(key);
        inflight.delete(key);
        return null;
      },
    );
    inflight.set(key, pending);
  }
  return pending;
}

function reloadThisDocument(): void {
  if (typeof window !== 'undefined') window.location.reload();
}

/**
 * The person's third try. A browser keeps a module whose fetch failed as failed for as long as the document
 * lives, and answers a second `import()` of the same file with the same failure without asking the network,
 * so asking again here could only fail, whatever the connection now is. A new document starts with an empty
 * module map, and the sample is a page with nothing to lose, so the try is a reload. The promise stays
 * pending: the page is leaving. A sample that is not in the failed state is simply asked for.
 */
export function retryStaticVaultSource(
  source: LoadableSample,
  locale = 'en',
  reloadDocument: () => void = reloadThisDocument,
): Promise<StaticVaultSource | null> {
  if (!failed.has(sampleKey(source, locale))) return loadStaticVaultSource(source, locale);
  reloadDocument();
  return new Promise(() => undefined);
}

export const bundledSamples = {
  load: loadStaticVaultSource,
  retry: retryStaticVaultSource,
};

/** Test isolation: forgets every loaded sample so a test can watch the load itself. */
export function resetStaticVaultSourcesForTests(): void {
  loaded.clear();
  inflight.clear();
  failed.clear();
}
