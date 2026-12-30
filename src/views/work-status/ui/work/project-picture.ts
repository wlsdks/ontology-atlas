import { useEffect, useState } from 'react';

import { call } from '@/shared/lib/atlas-client/call';
import type { PictureKind, ProjectPicture } from '@/shared/contract/work-status';

import { groundOf, type PictureGround } from '../../model/work/picture-ground';

export interface DrawnPicture {
  url: string;
  ground: PictureGround;
}

const TYPES: Record<PictureKind, string> = { svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon' };
/** The largest square it stands in, on a screen of two pixels a point. */
const SIDE = 56;

/** By project: a project's icon does not change while the page runs, and it stands in several places. */
const drawn = new Map<string, Promise<DrawnPicture | null>>();

/** Drawn once as small as it is shown, so that a page keeps two kilobytes and not the file. As an image an SVG runs no script and asks for nothing. */
async function draw({ kind, base64 }: ProjectPicture): Promise<DrawnPicture | null> {
  const image = new Image(SIDE, SIDE);
  image.src = `data:${TYPES[kind]};base64,${base64}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = SIDE;
  canvas.height = SIDE;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  const [width, height] = [image.naturalWidth || SIDE, image.naturalHeight || SIDE];
  const scale = SIDE / Math.max(width, height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, (SIDE - width * scale) / 2, (SIDE - height * scale) / 2, width * scale, height * scale);
  const ground = groundOf(context.getImageData(0, 0, SIDE, SIDE).data);
  return { url: canvas.toDataURL('image/png'), ground };
}

const pictureOf = (path: string): Promise<DrawnPicture | null> => {
  let asked = drawn.get(path);
  if (!asked) {
    asked = call('project_picture', { repositoryPath: path }).then((reply) => {
      // eslint-disable-next-line no-restricted-syntax -- an icon the browser cannot draw is no icon: the letter stands there
      if (reply.kind === 'ok') return reply.value && draw(reply.value).catch(() => null);
      drawn.delete(path);
      return null;
    });
    drawn.set(path, asked);
  }
  return asked;
};

/** The project's own icon; `null` until it is drawn, and where the project has none. */
export function useProjectPicture(path: string): DrawnPicture | null {
  const [read, setRead] = useState<{ path: string; picture: DrawnPicture | null } | null>(null);
  useEffect(() => {
    let isGone = false;
    void pictureOf(path).then((picture) => {
      if (!isGone) setRead({ path, picture });
    });
    return () => {
      isGone = true;
    };
  }, [path]);
  return read?.path === path ? read.picture : null;
}
