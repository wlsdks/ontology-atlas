import { scenePicture } from '../core/scenes';
import { pictureLocale } from '../play/places';
import { pictureFile } from '../play/pictures';
import { screenOf } from './screens';
import type { PartId } from './part-names';

export interface PartPicture {
  file: string;
  /** At a phone's width, in the page's pixels. */
  width: number;
  height: number;
}

/** The screen each part is explained with; what an agent changed is pressed by hand and draws itself (`PhoneUndo`). */
export function pictureOfPart(part: Exclude<PartId, 'git'>, locale: string): PartPicture {
  const measured = (name: 'wiki' | 'review'): PartPicture => {
    const { file, size } = screenOf(name, locale);
    return { file, width: size[0], height: size[1] };
  };
  switch (part) {
    case 'tickets':
      return { file: scenePicture('tickets', 'phone', 'done', locale), width: 358, height: 455 };
    case 'harness':
      return { file: scenePicture('harness', 'phone', 'done', locale), width: 358, height: 295 };
    case 'computer':
      return { file: scenePicture('computer', 'phone', 'done', locale), width: 358, height: 438 };
    case 'map':
      return { file: pictureFile('part-map', locale), width: 358, height: 404 };
    case 'menuBar':
      return { file: `/gateway/core/panel-asks.${pictureLocale(locale)}.webp`, width: 420, height: 559 };
    case 'wiki':
    case 'review':
      return measured(part);
  }
}
