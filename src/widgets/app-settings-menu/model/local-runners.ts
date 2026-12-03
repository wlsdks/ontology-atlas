/**
 * The local runners the models tab names, as default addresses rather than a second store;
 * the one saved runner lives in `local-endpoint.ts` and the connected row is derived from it.
 * An unchecked row says "not connected", never "off"; every probe is a sent-log line, so the
 * screen never probes on its own.
 */
export type LocalRunnerId = 'ollama' | 'lmstudio' | 'llamacpp' | 'custom';

export interface LocalRunner {
  id: LocalRunnerId;
  labelKey: 'runnerOllama' | 'runnerLmStudio' | 'runnerLlamaCpp' | 'runnerCustom';
  defaultBaseUrl: string;
  /**
   * The row's marker, spelled out rather than assembled: the installed-app probe
   * (`webview_verify/ai_settings_verify.js`) finds the typed row by it, and the probe-marker
   * contract counts only a marker that exists literally in the product source.
   */
  rowTestId: string;
  /** Letters on the row's mark, since no runner's logo is bundled; the typed address has none. */
  monogram: string | null;
}

export const LOCAL_RUNNERS: readonly LocalRunner[] = [
  { id: 'ollama', labelKey: 'runnerOllama', defaultBaseUrl: 'http://localhost:11434', rowTestId: 'ai-provider-local-ollama', monogram: 'O' },
  { id: 'lmstudio', labelKey: 'runnerLmStudio', defaultBaseUrl: 'http://localhost:1234', rowTestId: 'ai-provider-local-lmstudio', monogram: 'LM' },
  { id: 'llamacpp', labelKey: 'runnerLlamaCpp', defaultBaseUrl: 'http://localhost:8080', rowTestId: 'ai-provider-local-llamacpp', monogram: 'L' },
  { id: 'custom', labelKey: 'runnerCustom', defaultBaseUrl: '', rowTestId: 'ai-provider-local-custom', monogram: null },
];

/**
 * One spelling per address: trailing slashes and a trailing v1 segment are dropped (LM Studio
 * documents the `/v1/` form), and the scheme and host are case-insensitive.
 */
export function normalizeRunnerBaseUrl(raw: string): string {
  let url = raw.trim().replace(/\/+$/, '');
  if (url.toLowerCase().endsWith('/v1')) url = url.slice(0, -3).replace(/\/+$/, '');
  const scheme = url.indexOf('://');
  if (scheme < 0) return url;
  const authorityEnd = url.indexOf('/', scheme + 3);
  const head = authorityEnd < 0 ? url : url.slice(0, authorityEnd);
  const tail = authorityEnd < 0 ? '' : url.slice(authorityEnd);
  return head.toLowerCase() + tail;
}

export function runnerForBaseUrl(baseUrl: string): LocalRunnerId {
  const normalized = normalizeRunnerBaseUrl(baseUrl);
  if (!normalized) return 'custom';
  const preset = LOCAL_RUNNERS.find(
    (runner) => runner.defaultBaseUrl && normalizeRunnerBaseUrl(runner.defaultBaseUrl) === normalized,
  );
  return preset ? preset.id : 'custom';
}
