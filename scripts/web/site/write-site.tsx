import { createMemoryHistory, RouterProvider } from '@tanstack/react-router';
import type { ReactElement } from 'react';
import { IntlProvider } from 'use-intl';

import { routing } from '@/i18n/routing';
import { loadWorkbenchCatalog } from '@/i18n/workbench-catalog';
import type { AppLocale } from '@/i18n/locales';
import { LocaleRedirect } from '@/shared/ui/routing/locale-redirect';
import { GatewayEntryFallback } from '@/shared/ui/fallbacks/gateway-entry-fallback';
import { AppOnlyPage } from '@/views/app-only';
import { earlyPressScript, openingScript, visitorScript } from '@/views/download';
import { absoluteUrl } from '@/shared/config';
import { newerPageScript } from '../../../src/app/document/newer-page';
import { SiteDocument, type SiteAssets, type SiteDocumentPage } from '../../../src/app/document/SiteDocument';
import { APP_ONLY_FACE_CLASS, workbenchFaceClass } from '../../../src/app/providers/app-address-face-class';
import { createAtlasRouter } from '../../../src/app/router/create-atlas-router';
import { MetadataTags } from '../../../src/app/routes/-site/metadata-tags';
import { messageReader, screenMetadata } from '../../../src/app/routes/-site/screen-metadata';
import { siteMetadata } from '@/shared/lib/public-pages/site-metadata';
import { BOOT_FRAME, bootScriptFor, listLocaleCodes } from '../../vite/atlas-index-html';
import { inlineScriptHash } from '../../vite/inline-script-hash';
import { listSitePages, type SitePage } from './list-site-pages';
import { llmsFullTxt, llmsTxt } from './llms';
import { recordBuildFacts } from './record-build-facts';
import { renderToHtml } from './render-to-html';
import { robotsTxt } from './robots';
import { rootRedirectScript } from './root-redirect-script';
import { sitemapEntries, sitemapXml } from './sitemap';

export type { SiteAssets } from '../../../src/app/document/SiteDocument';

/** The files every page links, and what a page adds for the routes it renders (`read-site-assets.mjs`). */
export interface SiteAssetsReader extends SiteAssets {
  forRoutes(routeIds: string[]): SiteAssets;
}

const DOWNLOAD_ROUTE = '/$locale/_site/download';
const OVERVIEW_ROUTE = '/$locale/_site/overview';

/** What a page must settle before its first paint, besides the language: `/download` its picture, and both that offer a file whose computer this is. From then on both keep a press that comes before their code. */
const pageScripts = (routeIds: string[]): string[] => [
  ...(routeIds.includes(DOWNLOAD_ROUTE) ? [openingScript()] : []),
  ...(routeIds.includes(DOWNLOAD_ROUTE) || routeIds.includes(OVERVIEW_ROUTE) ? [visitorScript(), earlyPressScript()] : []),
];

/** One written file: its path inside the site folder, with `/` on every platform, and its text. */
export interface SiteFile {
  path: string;
  text: string;
}

interface WriterContext {
  root: string;
  assets: SiteAssetsReader;
  bootScript: string;
}

/**
 * The policy source of every inline script a rendered page runs: a `<script>` with no `src` and no data `type`
 * (`application/json`, `application/ld+json`). The build wrote each of them, the boot script and the router's
 * own among them, so the page's policy allows exactly these and nothing a page's content could add.
 */
function inlineScriptHashesIn(html: string): string[] {
  const hashes = new Set<string>();
  for (const [, attributes, text] of html.matchAll(/<script((?:\s[^>]*)?)>([\s\S]*?)<\/script>/g)) {
    if (!text || /\ssrc=/.test(attributes!) || /\stype="(?!module"|text\/javascript")/.test(attributes!)) continue;
    hashes.add(inlineScriptHash(text));
  }
  return [...hashes];
}

/**
 * A page's document as text. It is rendered twice: the first pass finds the inline scripts the page holds, the
 * second states the policy that allows exactly those, in the head and in the record the browser reads back.
 */
async function renderPage(document: (inlineScriptHashes: readonly string[]) => ReactElement): Promise<string> {
  return renderToHtml(document(inlineScriptHashesIn(await renderToHtml(document([])))));
}

const matchedRoutes = (router: ReturnType<typeof createAtlasRouter>) => router.state.matches.map((match) => match.routeId as string);

const documentPage = (
  locale: AppLocale,
  context: WriterContext,
  entry?: SiteDocumentPage['entry'],
  routeIds: string[] = [],
  inlineScriptHashes: readonly string[] = [],
): SiteDocumentPage => ({
  locale,
  assets: context.assets.forRoutes(routeIds),
  bootScript: [context.bootScript, ...(entry ? [newerPageScript()] : []), ...pageScripts(routeIds)].join(';'),
  inlineScriptHashes,
  ...(entry ? { entry } : {}),
});

/** A page of the public site: loaded through the router, written with the record of what the build knew, hydrated in the browser. */
async function writeRouterPage(page: Extract<SitePage, { kind: 'router' }>, context: WriterContext): Promise<string> {
  const { facts, recorded } = recordBuildFacts();
  const router = createAtlasRouter({ history: createMemoryHistory({ initialEntries: [page.path] }), buildFacts: facts });
  await router.load();
  const failed = router.state.matches.find((match) => match.status !== 'success');
  if (failed) throw new Error(`${page.path} did not load: ${failed.routeId} is ${failed.status}${failed.error ? ` (${String(failed.error)})` : ''}`);
  return renderPage((hashes) => (
    <SiteDocument page={documentPage(page.locale, context, { recordedFacts: recorded, hydratesPath: page.path }, matchedRoutes(router), hashes)}>
      <RouterProvider router={router} />
    </SiteDocument>
  ));
}

/**
 * An address of the installed app, as a browser opens it: the page that says the app is needed, and beside it the
 * boot frame the app paints first. Neither runs a screen, so the map never runs in Node and the page needs no
 * script. `AppAddressFaces` shows one face by `data-shell` before the first paint.
 */
async function writeAppAddress(page: Extract<SitePage, { kind: 'app-address' | 'locale-entry' }>, context: WriterContext): Promise<string> {
  const messages = await loadWorkbenchCatalog(page.locale);
  const resolved = screenMetadata(page.head, page.locale, messageReader(page.locale, messages));
  const atEntry = page.kind === 'locale-entry';
  return renderPage((hashes) => (
    <SiteDocument
      page={documentPage(page.locale, context, undefined, [], hashes)}
      head={<MetadataTags resolved={resolved} />}
      {...(atEntry ? {} : { bootFrame: BOOT_FRAME })}
    >
      {atEntry ? (
        <div data-face="workbench" className={workbenchFaceClass(true)}>
          <IntlProvider locale={page.locale} messages={{ download: messages.download, overview: messages.overview }} timeZone="UTC">
            <GatewayEntryFallback locale={page.locale} />
          </IntlProvider>
        </div>
      ) : (
        <>
          <div data-face="app-only" className={APP_ONLY_FACE_CLASS}>
            <IntlProvider locale={page.locale} messages={{ appOnly: messages.appOnly }} timeZone="UTC">
              <AppOnlyPage locale={page.locale} />
            </IntlProvider>
          </div>
        </>
      )}
    </SiteDocument>
  ));
}

/** `/`: it decides the language and nothing else; query and hash carry deep links and arrive unchanged. */
function writeRoot(context: WriterContext): Promise<string> {
  const defaultLocale = routing.defaultLocale as AppLocale;
  const metadata = { ...siteMetadata(), alternates: { canonical: absoluteUrl(`/${defaultLocale}/overview/`) } };
  return renderPage((hashes) => (
    <SiteDocument
      page={documentPage(defaultLocale, context, undefined, [], hashes)}
      head={<MetadataTags resolved={{ metadata, title: 'Ontology Atlas' }} />}
      inlineScript={rootRedirectScript()}
    >
      <LocaleRedirect />
    </SiteDocument>
  ));
}

/**
 * The page any unknown address is served: a hosted site answers every missing path with this file, so it
 * cannot know the address it stands at and the browser renders the router at the real one instead of hydrating.
 */
async function writeNotFound(context: WriterContext): Promise<string> {
  const { facts, recorded } = recordBuildFacts();
  const router = createAtlasRouter({ history: createMemoryHistory({ initialEntries: ['/not-found/'] }), buildFacts: facts });
  await router.load();
  const defaultLocale = routing.defaultLocale as AppLocale;
  const metadata = { ...siteMetadata(), robots: { index: false, follow: true } };
  return renderPage((hashes) => (
    <SiteDocument
      page={documentPage(defaultLocale, context, { recordedFacts: recorded }, matchedRoutes(router), hashes)}
      head={<MetadataTags resolved={{ metadata, title: 'Ontology Atlas' }} />}
    >
      <RouterProvider router={router} />
    </SiteDocument>
  ));
}

const pagePath = (path: string) => (path === '/' ? 'index.html' : `${path.slice(1)}index.html`);

/**
 * The whole website as files: one HTML page for every address the router holds, the root and the 404 page,
 * and the four text files crawlers read. Nothing here touches the disk, so a test can read any page.
 */
export async function writeSite({ root, assets }: { root: string; assets: SiteAssetsReader }): Promise<SiteFile[]> {
  const context: WriterContext = {
    root,
    assets,
    bootScript: bootScriptFor(listLocaleCodes(root)),
  };
  const router = createAtlasRouter({ history: createMemoryHistory({ initialEntries: ['/'] }) });
  // Together, not one after another: most of a page's wait is Git answering when its source was changed, and
  // those questions run as processes beside the one that renders.
  const files: SiteFile[] = await Promise.all(
    listSitePages(router).map(async (page) => ({
      path: pagePath(page.path),
      text: page.kind === 'router' ? await writeRouterPage(page, context) : await writeAppAddress(page, context),
    })),
  );
  files.push(
    { path: pagePath('/'), text: await writeRoot(context) },
    { path: '404.html', text: await writeNotFound(context) },
    { path: 'sitemap.xml', text: sitemapXml(sitemapEntries()) },
    { path: 'robots.txt', text: robotsTxt() },
    { path: 'llms.txt', text: llmsTxt() },
    { path: 'llms-full.txt', text: llmsFullTxt() },
  );
  return files;
}
