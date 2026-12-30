import { writeFileSync } from "node:fs";
import path from "node:path";

import type { Browser } from "@playwright/test";

import { CHAPTERS, PHONE_SLOTS, type Chapters } from "../../../../src/views/download/lib/play/chapters";
import { CARRIED, MOMENTS, type Form, type Moment, type Place, type Places } from "../../../../src/views/download/lib/play/moments";
import { refuseForeign } from "../work/example-only";
import type { CaptureLocale } from "../work/words";
import { chapterWindows, phoneChapters, wideBeats, type PhoneBeat } from "./chapter-scenes";
import { colorAt, composePictures, type PictureSet } from "./compose-picture";
import type { LonePart } from "./lone-part";
import type { Shooting } from "./open-story";
import { phoneStory, SLOT } from "./phone-frames";
import { PHONE_SCALE } from "./phone-parts";
import { storyWordsOf } from "./story-words";
import { WIDE_SCALE, wideStory, WINDOWS, type WideStory } from "./wide-windows";

/** Takes every picture of the story the website's Overview tells, and writes beside them where each thing to press stands. */

/** Windows of the app open at one time. */
const AT_ONCE = 4;
/** The lowest at which small letters on the app's dark grounds still stand as clean as in the app. */
const QUALITY = { wide: 0.62, plate: 0.8, phone: 0.56 };
/** The download page shows this one by itself. */
const STILL_WINDOW = "wide-report";
/** After the cancelled merge the wide window is the same as before it, so the page shows that picture again. */
const SAME_PICTURE: Partial<Record<Moment, Moment>> = { cancelled: "branches" };

async function inTurn<Result>(jobs: readonly (() => Promise<Result>)[]): Promise<Result[]> {
  const waiting = [...jobs];
  const results: Result[] = [];
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    for (let job = waiting.shift(); job; job = waiting.shift()) results.push(await job());
  }));
  return results;
}

function everyMoment(form: Form, places: Partial<Record<string, Place>>): Record<Moment, Place> {
  const missing = MOMENTS.filter((moment) => !places[moment]);
  if (missing.length) throw new Error(`the ${form} story has no picture of ${missing.join(", ")}`);
  return Object.fromEntries(MOMENTS.map((moment) => [moment, places[moment]!])) as Record<Moment, Place>;
}

export interface StoryFolders { pictures: string; places: string }

export async function shootStory(browser: Browser, { baseUrl, locale, folders }: { baseUrl: string; locale: CaptureLocale; folders: StoryFolders }): Promise<void> {
  const shooting: Shooting = { browser, baseUrl, locale, words: storyWordsOf(locale) };
  const save = async (set: PictureSet): Promise<Places["differs"]> => {
    const kept = await composePictures(browser, set);
    for (const { name, webp } of kept) if (webp) writeFileSync(path.join(folders.pictures, `${name}.${locale}.webp`), webp);
    return Object.fromEntries(kept.flatMap(({ name, differsFrom }) => (differsFrom ? [[name, differsFrom]] : [])));
  };
  const measured = {} as Record<Form, Places>;
  let beats = {} as ReturnType<typeof wideBeats>;

  for (const form of ["wide", "low"] as const) {
    const size = WINDOWS[form];
    const parts = await inTurn(wideStory(shooting, size));
    const shots: WideStory["shots"] = Object.assign({}, ...parts.map((part) => part.shots));
    const { carry, plate } = parts.find((part) => part.carry)!;
    const pngs = [...MOMENTS, ...CARRIED].flatMap((name) => { const shot = shots[SAME_PICTURE[name as Moment] ?? name]; return shot ? [{ name, png: shot.png }] : []; });
    const windows = form === "wide" ? Object.assign({}, ...(await inTurn(chapterWindows(shooting)))) as Awaited<ReturnType<ReturnType<typeof chapterWindows>[number]>> : {};
    if (form === "wide") beats = wideBeats(shots, windows);
    const named = [...pngs.map(({ name, png }) => ({ name: `${form}-${name}`, png })), ...Object.entries(windows).map(([name, { png }]) => ({ name: `chapter-${name}`, png }))];
    const differs = await save({ ...size, scale: WIDE_SCALE, quality: QUALITY.wide, pictures: named.map(({ name, png }) => ({ name, isAlone: name === STILL_WINDOW, layers: [{ png, scale: WIDE_SCALE, at: [0, 0, size.width, size.height], radius: 0 }] })) });
    if (form === "wide") await save({ width: carry!.plate[0], height: carry!.plate[1], scale: WIDE_SCALE, quality: QUALITY.plate, pictures: [{ name: "plate", layers: [{ png: plate!, scale: WIDE_SCALE, at: [0, 0, ...carry!.plate], radius: 10 }] }] });
    const [x, y] = Object.values(shots.begins!.place.rows!)[0]!;
    measured[form] = {
      size: [size.width, size.height], differs, carry: carry!, listGround: await colorAt(browser, shots.begins!.png, WIDE_SCALE, [x + 2, y + 2]),
      moments: everyMoment(form, Object.fromEntries(Object.entries(shots).map(([name, { place }]) => [name, place]))),
    };
    console.log(`captured the ${form} story (${locale})`);
  }

  const parts = await inTurn(phoneStory(shooting));
  const shots = Object.assign({}, ...parts.map((part) => part.shots)) as NonNullable<Awaited<ReturnType<ReturnType<typeof phoneStory>[number]>>>["shots"];
  const differs = await save({ ...SLOT, scale: PHONE_SCALE, quality: QUALITY.phone, pictures: [...MOMENTS, ...CARRIED].flatMap((name) => (shots[name] ? [{ name: `phone-${name}`, layers: shots[name].layers }] : [])) });
  measured.phone = { size: [SLOT.width, SLOT.height], differs, carry: parts.find((part) => part.carry)!.carry!, moments: everyMoment("phone", Object.fromEntries(Object.entries(shots).map(([name, shot]) => [name, shot!.place]))) };
  console.log(`captured the phone story (${locale})`);

  for (const [name, { png, width, height }] of Object.entries(Object.assign({}, ...parts.map(({ alone }) => alone)) as Record<string, LonePart>)) {
    await save({ width, height, scale: PHONE_SCALE, quality: QUALITY.phone, pictures: [{ name, layers: [{ png, scale: PHONE_SCALE, at: [0, 0, width, height], radius: 12 }] }] });
    measured.phone = { ...measured.phone, alone: { ...measured.phone.alone, [name]: [width, height] } };
  }
  const chosenMap = parts.find((part) => part.chosenMap)!.chosenMap!;
  const phone = Object.assign({}, ...(await inTurn(phoneChapters(shooting, chosenMap)))) as Record<string, PhoneBeat>;
  const chapters: Partial<Record<keyof Chapters, Chapters[keyof Chapters]>> = {};
  for (const chapter of CHAPTERS) {
    const slot = PHONE_SLOTS[chapter];
    const shown = beats[chapter].map((beat) => {
      const part = phone[beat.phone];
      if (!part) throw new Error(`the chapters have no part ${beat.phone} for a phone`);
      if (part.height > slot) throw new Error(`${beat.phone} is ${part.height} px high, and the slot of ${chapter} ${slot}`);
      return { beat, part, top: Math.round((slot - part.height) / 2) };
    });
    const pictures = new Map(shown.map(({ beat, part, top }) => [beat.phone, part.layers.map((piece) => ({ ...piece, at: [piece.at[0], piece.at[1] + top, piece.at[2], piece.at[3]] as const }))]));
    await save({ width: SLOT.width, height: slot, scale: PHONE_SCALE, quality: QUALITY.phone, pictures: [...pictures].map(([name, layers]) => ({ name: `part-${name}`, layers, isAlone: true })) });
    chapters[chapter] = shown.map(({ beat: { phone: name, phoneLit = [], ...beat }, part, top }) => ({
      ...beat, phone: { picture: `part-${name}`, lit: phoneLit.flatMap((lit) => part.lit?.[lit] ?? []).map(([x, y, width, height]) => [x, y + top, width, height] as const) },
    }));
  }
  // `PHONE_SLOTS` is as high as the highest of these in either language, and no higher.
  const highest = CHAPTERS.map((chapter) => `${chapter} ${Math.max(...beats[chapter].map((beat) => phone[beat.phone]!.height))}`);
  console.log(`captured the chapters (${locale}); on a phone the highest parts are: ${highest.join(", ")}`);

  const text = `${JSON.stringify({ ...measured, chapters }, null, 1)}\n`;
  refuseForeign(text, "what was measured");
  writeFileSync(path.join(folders.places, `places.${locale}.json`), text);
}
