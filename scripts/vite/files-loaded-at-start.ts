import type { Plugin } from 'vite';

interface BuiltFile {
  type: 'chunk' | 'asset';
  isEntry?: boolean;
  imports?: readonly string[];
}

/** The files the document's entry imports, directly or not: every one is loaded before any screen can ask for more. */
export function filesLoadedAtStart(bundle: Readonly<Record<string, BuiltFile>>): ReadonlySet<string> {
  const loaded = new Set<string>();
  const visit = (fileName: string) => {
    if (loaded.has(fileName)) return;
    loaded.add(fileName);
    bundle[fileName]?.imports?.forEach(visit);
  };
  for (const [fileName, file] of Object.entries(bundle)) if (file.isEntry) visit(fileName);
  return loaded;
}

/**
 * Vite writes beside each `import()` the files to fetch along with it. Those the document already loaded are left out:
 * asking for them again does nothing, and their names are part of what the map loads first.
 */
export function preloadWithoutFilesLoadedAtStart(): { plugin: Plugin; resolveDependencies: (fileName: string, files: string[], host: { hostType: 'html' | 'js' }) => string[] } {
  let loaded: ReadonlySet<string> = new Set();
  return {
    plugin: {
      name: 'atlas-files-loaded-at-start',
      apply: 'build',
      enforce: 'pre',
      generateBundle(_options, bundle) {
        loaded = filesLoadedAtStart(bundle);
      },
    },
    resolveDependencies: (_fileName, files, { hostType }) => (hostType === 'html' ? files : files.filter((file) => !loaded.has(file))),
  };
}
