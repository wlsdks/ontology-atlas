import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import type { MeasuredScreen, PhonePicture } from "../../../../src/views/download/lib/phone/screens";
import { composePictures } from "../story/compose-picture";
import { refuseForeign } from "../work/example-only";
import { PHONE_SCREENS, SCALE, shootPhoneScreen, type Shooting } from "./phone-screens";

/** Writes the screens the phone's Overview explains the app with, and beside the page's code their sizes and presses. */

const QUALITY = 0.6;

export async function shootPhone({ folders, ...shooting }: Shooting & { folders: { pictures: string; places: string } }): Promise<void> {
  const { browser, locale } = shooting;
  mkdirSync(folders.pictures, { recursive: true });
  const measured: Partial<Record<PhonePicture, MeasuredScreen>> = {};
  for (const name of Object.keys(PHONE_SCREENS) as PhonePicture[]) {
    const { png, size, ground, presses } = await shootPhoneScreen(shooting, name);
    const [width, height] = size;
    const whole = [0, 0, width, height] as const;
    const [kept] = await composePictures(browser, { width, height, scale: SCALE, quality: QUALITY, pictures: [{ name, isAlone: true, layers: [{ png, scale: SCALE, from: whole, at: whole, radius: 0 }] }] });
    writeFileSync(path.join(folders.pictures, `${name}.${locale}.webp`), kept!.webp!);
    measured[name] = { size, ground, presses };
    console.log(`captured ${name} (phone, ${locale})`);
  }
  const text = `${JSON.stringify(measured, null, 1)}\n`;
  refuseForeign(text, "what was measured");
  writeFileSync(path.join(folders.places, `screens.${locale}.json`), text);
}
