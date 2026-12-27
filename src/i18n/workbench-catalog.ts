import { useSyncExternalStore } from 'react';

import type { AppLocale } from '@/i18n/locales';

/**
 * The workbench's messages, fetched one namespace file at a time as the parts that read them load: the
 * layout's and the screen's before either renders (`workbench-namespaces.ts`). Each locale keeps one catalog that only grows, so a namespace arrives
 * once and a screen left behind keeps its words for a chat it parked.
 *
 * Dynamic imports only: a static import would put all four locales into every page's JavaScript
 * (`standalone-messages-server-only.contract.test.ts`).
 */
export type MessageCatalog = Record<string, unknown>;

const featureFiles = import.meta.glob<MessageCatalog>('/src/features/*/messages/*/*.json', { import: 'default' });

/** By `/messages/<locale>/<namespace>.json`, also where the file stands in a feature's own folder. */
const namespaceFiles = Object.fromEntries(
  Object.entries({ ...import.meta.glob<MessageCatalog>('/messages/*/*.json', { import: 'default' }), ...featureFiles }).map(
    ([file, load]) => [file.slice(file.lastIndexOf('/messages/')), load],
  ),
);

/** The words of every feature that keeps its own: the layout's, since a feature's parts stand on every screen. */
export const FEATURE_NAMESPACES: readonly string[] = [
  ...new Set(Object.keys(featureFiles).map((file) => file.slice(file.lastIndexOf('/') + 1, -'.json'.length))),
];

const NO_MESSAGES: MessageCatalog = {};
/** Asked for by a part that is drawn on whichever screen, so another language brings them with its own. */
const stays = new Set<string>();
const catalogs = new Map<AppLocale, MessageCatalog>();
const arriving = new Map<string, Promise<MessageCatalog>>();
const listeners = new Set<() => void>();

function namespaceFile(locale: AppLocale, namespace: string): Promise<MessageCatalog> {
  const address = `/messages/${locale}/${namespace}.json`;
  const pending = arriving.get(address);
  if (pending) return pending;
  const load = namespaceFiles[address];
  if (!load) throw new Error(`${address} does not exist`);
  const file = load();
  arriving.set(address, file);
  return file;
}

/** Resolves with the locale's catalog once it holds every namespace named. */
export async function loadWorkbenchMessages(locale: AppLocale, namespaces: readonly string[]): Promise<MessageCatalog> {
  const missing = [...namespaces, ...stays].filter((namespace) => !Object.hasOwn(catalogs.get(locale) ?? NO_MESSAGES, namespace));
  if (missing.length === 0) return catalogs.get(locale) ?? NO_MESSAGES;
  const files = await Promise.all(missing.map((namespace) => namespaceFile(locale, namespace)));
  const arrived = Object.fromEntries(missing.map((namespace, index) => [namespace, files[index]]));
  const catalog = catalogs.get(locale);
  // The same object, grown: every translator is remade for a new one, and no part draws before its own words are here.
  if (catalog) return Object.assign(catalog, arrived);
  catalogs.set(locale, arrived);
  for (const listener of listeners) listener();
  return arrived;
}

/** For a part that comes after the first screen and then stays: its words come with it, and with every language after. */
export async function loadLaterMessages(locale: AppLocale, namespaces: readonly string[]): Promise<void> {
  await loadWorkbenchMessages(locale, namespaces);
  for (const namespace of namespaces) stays.add(namespace);
}

/** Every namespace of one language: what the build machine reads to write the website's pages. */
export function loadWorkbenchCatalog(locale: AppLocale): Promise<MessageCatalog> {
  const folder = `/messages/${locale}/`;
  const namespaces = Object.keys(namespaceFiles)
    .filter((address) => address.startsWith(folder))
    .map((address) => address.slice(folder.length, -'.json'.length));
  return loadWorkbenchMessages(locale, namespaces);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The locale's catalog, one object while it grows; another language's renders the tree again. */
export function useWorkbenchMessages(locale: AppLocale): MessageCatalog {
  const read = () => catalogs.get(locale) ?? NO_MESSAGES;
  return useSyncExternalStore(subscribe, read, read);
}
