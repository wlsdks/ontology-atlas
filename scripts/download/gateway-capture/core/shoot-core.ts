import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { Browser } from "@playwright/test";

import type { MeasuredScene } from "../../../../src/views/download/lib/core/scenes";
import { composePictures } from "../story/compose-picture";
import { refuseForeign } from "../work/example-only";
import type { CaptureLocale } from "../work/words";
import { FORMS, SCENES, shootScene, type Form, type SceneName } from "./core-windows";

/** Writes the pictures of the download page's parts, and beside the page's code where each piece that comes in stands. */

const QUALITY: Record<Form, number> = { wide: 0.72, phone: 0.6 };

export async function shootCore({ browser, baseUrl, locale, folders }: { browser: Browser; baseUrl: string; locale: CaptureLocale; folders: { pictures: string; places: string } }): Promise<void> {
  mkdirSync(folders.pictures, { recursive: true });
  const measured: Partial<Record<SceneName, Record<Form, MeasuredScene>>> = {};
  for (const name of Object.keys(SCENES) as SceneName[]) {
    const forms: Partial<Record<Form, MeasuredScene>> = {};
    for (const form of Object.keys(FORMS) as Form[]) {
      const { before, done, shows, ground, pieces } = await shootScene({ browser, baseUrl, locale }, name, form);
      const { scale } = FORMS[form];
      const [, , width, height] = shows;
      const pictures = Object.entries({ before, done }).map(([moment, png]) => ({ name: moment, isAlone: true, layers: [{ png, scale, from: shows, at: [0, 0, width, height] as const, radius: 0 }] }));
      for (const { name: moment, webp } of await composePictures(browser, { width, height, scale, quality: QUALITY[form], pictures })) writeFileSync(path.join(folders.pictures, `${name}-${form}-${moment}.${locale}.webp`), webp!);
      forms[form] = { size: [width, height], ground, pieces };
      console.log(`captured ${name} (${form}, ${locale})`);
    }
    measured[name] = forms as Record<Form, MeasuredScene>;
  }
  const text = `${JSON.stringify(measured, null, 1)}\n`;
  refuseForeign(text, "what was measured");
  writeFileSync(path.join(folders.places, `places.${locale}.json`), text);
}
