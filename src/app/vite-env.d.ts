/// <reference types="vite/client" />

/** The boot stylesheet `scripts/vite/atlas-index-html.ts` serves under this id. */
declare module 'virtual:atlas-boot.css';

/**
 * The build's own variables (`envPrefix` and `define` in `vite.config.ts`). Each is a string or, where the
 * build set none, absent: a reader states what it does then.
 */
interface ImportMetaEnv {
  /** The version in `package.json`; the build always sets it, a tool that bypasses the build finds none. */
  readonly ATLAS_PUBLIC_RELEASE_VERSION?: string;
  /** The name of the code that makes the derived index's rows; `vite build` sets it, the dev server does not. */
  readonly ATLAS_PUBLIC_ROW_PRODUCER?: string;
  /** Comma-separated absolute paths of a vault to open first, for the maintainer's own build. */
  readonly ATLAS_PUBLIC_DOGFOOD_VAULT_PATHS?: string;
  /** The website's search-console verification codes, set by the deploy workflow. */
  readonly ATLAS_PUBLIC_GOOGLE_SITE_VERIFICATION?: string;
  readonly ATLAS_PUBLIC_BING_SITE_VERIFICATION?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
