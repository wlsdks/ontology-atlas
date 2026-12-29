import sizes from '@/public/gateway/overview/sizes.json';

/** A picture of the app `pnpm gateway:capture` takes in Korean and in English; its CSS size stands beside the files. */
export type PictureName = keyof typeof sizes;

export function pictureSize(name: PictureName): { width: number; height: number } {
  const [width, height] = sizes[name] as [number, number];
  return { width, height };
}

/** Korean visitors see the app in Korean, everyone else in English. */
export const pictureFile = (name: PictureName, locale: string): string => `/gateway/overview/${name}.${locale === 'ko' ? 'ko' : 'en'}.webp`;
