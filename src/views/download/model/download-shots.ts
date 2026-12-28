import { gatewayScreenLocale } from './gateway-screens';

/** The pictures of `/download` and the pixels each has, as `gateway-capture/work/download-shots.ts` shoots them. */
export const DOWNLOAD_SHOTS = {
  /** A finished task in the app's smallest window, the agent's report beside it. */
  'download-report': { width: 3120, height: 2160 },
  /** The first screen's three ways to start. */
  'download-start': { width: 906, height: 428 },
  /** A first task typed in, before Start. */
  'download-task': { width: 2091, height: 690 },
} as const;

export type DownloadShot = keyof typeof DOWNLOAD_SHOTS;

export function downloadShotSrc(name: DownloadShot, locale: string): string {
  return `/gateway/${name}.${gatewayScreenLocale(locale)}.webp`;
}
