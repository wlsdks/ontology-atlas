import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { promisify } from "node:util";

import { countIdle } from "./idle.mjs";
import { CONTROL_LIST, SCREEN_STATE, SCROLL_DOWN, STILLNESS, findControl, shownText } from "./page.mjs";

const run = promisify(execFile);
const ANSWER_WITHIN_MS = 20_000;
const READY_WITHIN_MS = 60_000;
const READY_TRY_MS = 1_000;
const FIND_WITHIN_MS = 5_000;
const WINDOW_STATES = ["shown", "covered", "minimised"];
/** Longer than the Dock takes to swallow a window. */
const PLACED_AFTER_MS = 1_500;
const DOWN = 1;
const UP = 2;
const RIGHT_DOWN = 3;
const RIGHT_UP = 4;
const MOVE = 5;
const DRAG = 6;

const MODIFIERS = { Shift: 1 << 17, Ctrl: 1 << 18, Alt: 1 << 19, Meta: 1 << 20 };
const NAMED_KEYS = {
  Enter: ["\r", 36], Tab: ["\t", 48], Space: [" ", 49], Backspace: ["\x7f", 51], Escape: ["\x1b", 53],
  Left: ["\uf702", 123], Right: ["\uf703", 124], Down: ["\uf701", 125], Up: ["\uf700", 126],
};
const LETTER_CODES = Object.fromEntries(
  Object.entries({ a: 0, s: 1, d: 2, f: 3, h: 4, g: 5, z: 6, x: 7, c: 8, v: 9, b: 11, q: 12, w: 13, e: 14, r: 15, y: 16, t: 17, 1: 18, 2: 19, 3: 20, 4: 21, 6: 22, 5: 23, 9: 25, 7: 26, 8: 28, 0: 29, o: 31, u: 32, i: 34, p: 35, l: 37, j: 38, k: 40, ";": 41, "'": 39, ",": 43, "/": 44, n: 45, m: 46 }),
);

/** `Meta+Shift+f` as the characters, key code and modifier flags macOS sends for it. */
export function parseKey(text) {
  const parts = text.split("+");
  const name = parts.pop();
  const flags = parts.reduce((sum, part) => {
    if (!(part in MODIFIERS)) throw new Error(`key:${text}: no modifier ${part}; use ${Object.keys(MODIFIERS).join(", ")}`);
    return sum | MODIFIERS[part];
  }, 0);
  if (flags & MODIFIERS.Meta && /^[cxv]$/i.test(name)) throw new Error(`key:${text}: the clipboard belongs to the person at this computer; use type:, or read window.walkCopied after a copy button`);
  const [chars, code] = NAMED_KEYS[name] ?? [name, LETTER_CODES[name?.toLowerCase()]];
  if (code === undefined) throw new Error(`key:${text}: no key ${name}; use ${Object.keys(NAMED_KEYS).join(", ")}, a letter or a digit`);
  return { chars, code, flags };
}

/** What differs between two readings of `SCREEN_STATE`, field by field. */
export function lost(before, after) {
  return Object.fromEntries(
    Object.keys(before)
      .filter((field) => JSON.stringify(before[field]) !== JSON.stringify(after[field]))
      .map((field) => [field, { was: before[field], is: after[field] }]),
  );
}

const point = (text) => {
  const numbers = text.split(",").map(Number);
  if (numbers.length < 2 || numbers.some(Number.isNaN)) throw new Error(`expected x,y but got "${text}"`);
  return numbers;
};

/** One walker's app: every act goes to its own window through files, never through the person's pointer. */
export class Drive {
  constructor(folder) {
    this.control = path.join(folder, "control");
    this.shots = path.join(folder, "shots");
    this.pictures = [];
  }

  async send(op, fields = {}, within = ANSWER_WITHIN_MS) {
    const id = randomUUID().slice(0, 8);
    const [asked, answered] = [path.join(this.control, "cmd.json"), path.join(this.control, `out-${id}.json`)];
    const until = Date.now() + within;
    const tick = async () => {
      if (Date.now() > until) throw new Error(`the app gave no answer to ${op} in ${within / 1000} s; is it running?`);
      await wait(5);
    };
    while (existsSync(asked)) await tick();
    writeFileSync(`${asked}.part`, JSON.stringify({ id, op, ...fields }));
    renameSync(`${asked}.part`, asked);
    while (!existsSync(answered)) await tick();
    const answer = readFileSync(answered, "utf8");
    rmSync(answered);
    return answer;
  }

  /** Waits for the first page: a question asked before the page exists is never answered. */
  async ready() {
    for (const until = Date.now() + READY_WITHIN_MS; ; ) {
      try {
        await this.send("eval", { js: "1" }, READY_TRY_MS);
        return await this.settle(5);
      } catch (error) {
        if (Date.now() > until) throw error;
      }
    }
  }

  /** Runs the body of a function in the page and returns what it returned. */
  async page(body) {
    const js = `(()=>{try{return JSON.stringify((()=>{${body}})())??"null"}catch(error){return JSON.stringify({pageError:String(error)})}})()`;
    const value = JSON.parse(JSON.parse(await this.send("eval", { js })) ?? "null");
    if (value?.pageError) throw new Error(value.pageError);
    return value;
  }

  mouse(kind, x, y, clicks = 1) {
    return this.send("mouse", { kind, x, y, clicks });
  }

  async press(x, y, times = 1) {
    await this.mouse(MOVE, x, y);
    await wait(30);
    for (let clicks = 1; clicks <= times; clicks += 1) {
      await this.mouse(DOWN, x, y, clicks);
      await wait(30);
      await this.mouse(UP, x, y, clicks);
    }
  }

  async find(query) {
    const until = Date.now() + FIND_WITHIN_MS;
    for (;;) {
      const found = await this.page(findControl(query));
      if (found) return found;
      if (Date.now() > until) throw new Error(`nothing on the screen is called "${query}"`);
      await wait(100);
    }
  }

  /** Waits until the page has held still for about 200 ms, at most `seconds`. */
  async settle(seconds = 3) {
    let [before, same] = [null, 0];
    for (const until = Date.now() + seconds * 1000; Date.now() < until && same < 3; ) {
      const now = await this.page(STILLNESS);
      same = now === before ? same + 1 : 0;
      before = now;
      await wait(60);
    }
  }

  async shot(name, op = "shot", fields = {}) {
    const [raw, picture] = [path.join(this.shots, `${name}.tiff`), path.join(this.shots, `${name}.png`)];
    await this.send(op, { ...fields, path: raw });
    this.pictures.push(run("/usr/bin/sips", ["-s", "format", "png", raw, "--out", picture]).finally(() => rmSync(raw, { force: true })));
    return picture;
  }

  /**
   * Leaves the screen as it stands and comes back twice, by Back and by the menu, and says what
   * was lost. `away` is the menu entry to visit in between.
   */
  async trip(away) {
    await this.page(SCROLL_DOWN);
    await this.settle();
    const before = await this.page(SCREEN_STATE);
    const home = (await this.page(`return document.querySelector("nav [aria-current=page]")?.getAttribute("href")??null`));
    const go = async (query) => {
      const { x, y } = await this.find(query);
      await this.press(x, y);
      await this.settle(5);
    };
    await go(away);
    await this.page("history.back();return null");
    await this.settle(5);
    const byBack = lost(before, await this.page(SCREEN_STATE));
    if (home === null) return { before, byBack, byMenu: "not tried: the menu marks no current screen" };
    await go(away);
    await go(`css=nav a[href="${home}"]`);
    return { before, byBack, byMenu: lost(before, await this.page(SCREEN_STATE)) };
  }

  finished() {
    return Promise.all(this.pictures);
  }
}

/** Each step a walk can take: `name:argument`. */
export const STEPS = {
  click: async (drive, query) => {
    const at = await drive.find(query);
    if (!at.disabled) await drive.press(at.x, at.y);
    return `${at.name} @${Math.round(at.x)},${Math.round(at.y)}${at.disabled ? " DISABLED, not pressed" : ""}${at.covered ? ` COVERED by ${at.covered}` : ""}`;
  },
  twice: async (drive, query) => {
    const at = await drive.find(query);
    await drive.press(at.x, at.y);
    await drive.press(at.x, at.y);
    return `${at.name}, pressed two times`;
  },
  hover: async (drive, query) => {
    const at = await drive.find(query);
    await drive.mouse(MOVE, at.x, at.y);
    return at.name;
  },
  at: (drive, where) => drive.press(...point(where)).then(() => where),
  double: (drive, where) => drive.press(...point(where), 2).then(() => where),
  menu: async (drive, where) => {
    const [x, y] = point(where);
    await drive.mouse(RIGHT_DOWN, x, y);
    await drive.mouse(RIGHT_UP, x, y);
    return where;
  },
  drag: async (drive, where) => {
    const [x, y, toX, toY] = point(where);
    await drive.mouse(MOVE, x, y);
    await drive.mouse(DOWN, x, y);
    for (let step = 1; step <= 20; step += 1) {
      await drive.mouse(DRAG, x + ((toX - x) * step) / 20, y + ((toY - y) * step) / 20);
      await wait(12);
    }
    await drive.mouse(UP, toX, toY);
    return where;
  },
  type: (drive, chars) => drive.send("text", { chars }).then(() => chars),
  key: (drive, text) => drive.send("key", parseKey(text)).then(() => text),
  back: (drive) => drive.page("history.back();return null").then(() => drive.settle(5)),
  settle: (drive, seconds) => drive.settle(Number(seconds || 3)),
  wait: (_drive, seconds) => wait(Number(seconds) * 1000),
  size: (drive, size) => {
    const [x, y] = point(size);
    return drive.send("size", { x, y }).then(() => size);
  },
  /** Answers the next file panels: paths split by `;`, or nothing to cancel. */
  pick: (drive, paths) => {
    writeFileSync(path.join(drive.control, "pick"), paths.replaceAll(";", "\n"));
    return paths || "cancel";
  },
  shot: (drive, name) => drive.shot(name),
  text: (drive, limit) => drive.page(shownText(Number(limit || 6000))),
  controls: (drive) => drive.page(CONTROL_LIST),
  state: (drive) => drive.page(SCREEN_STATE),
  trip: (drive, away) => drive.trip(away),
  js: (drive, body) => drive.page(/\breturn\b/.test(body) ? body : `return (${body})`),
  /** Puts the walk's own window in front, under the desktop picture or in the Dock, so `idle` can be read in each. */
  window: async (drive, state) => {
    if (!WINDOW_STATES.includes(state)) throw new Error(`window:${state}: use ${WINDOW_STATES.join(", ")}`);
    await drive.send("place", { chars: state });
    await wait(PLACED_AFTER_MS);
    const now = JSON.parse(await drive.send("place", { chars: state }));
    return { ...now, seenByPage: (await drive.page("return document.visibilityState")) === "visible" };
  },
  /** The page of the browser tab on show, which is no part of Atlas's: `js:<body>`, `key:Meta+w`, `type:<text>`, `focus` (reaches for the keyboard as a script in the page does, and says whether the page keeps it), `shot:<name>`, or `hit:x,y` for what a press there would reach. */
  web: async (drive, act) => {
    const [, what, argument] = /^(js|key|type|focus|shot|hit):?(.*)$/s.exec(act) ?? [];
    const send = (chars, fields) => drive.send("web", { chars, ...fields }).then(JSON.parse);
    if (what === "js") return send("js", { path: /\breturn\b/.test(argument) ? `(()=>{${argument}})()` : argument });
    if (what === "type") return send("text", { path: argument });
    if (what === "focus") return send("focus");
    if (what === "key") {
      const { chars, ...rest } = parseKey(argument);
      return send("key", { path: chars, ...rest });
    }
    if (what === "shot") return drive.shot(argument, "web", { chars: "shot" });
    if (what !== "hit") throw new Error(`web:${act}: use js, key, type, focus, shot or hit`);
    const [x, y] = point(argument);
    return send("hit", { x, y });
  },
  /** Closes the window as its red button does. */
  close: (drive) => drive.send("close").then(() => "asked"),
  /** What the menu bar item would show, and what its panel would hold. */
  menubar: (drive) => {
    const looks = path.join(drive.control, "menu-bar");
    return existsSync(looks) ? readFileSync(looks, "utf8") : "nothing yet";
  },
  /** The panel under the item: `open` (again: closes), `key:down`, `press:<words>`, `poke:<times>` on Moru in it, `look:light`, `say:en`, `trouble`, `example:<JSON file>` (a panel on made-up data alone), `example-later:<JSON file>` or `shot:<name>`, then what stands there. `moru:wait`, `long`, `question`, `news:<what>`, `show:<0 to 4>`, `tickle:<which>`, `answer`, `fail`, `done`, `open`, `later`, `point` or `shot:<name>` drives Moru on the screen. */
  panel: async (drive, act) => {
    const [, shoots, name] = /^((?:moru:)?shot:)(.*)$/.exec(act) ?? [];
    await drive.send("panel", { chars: shoots ? `${shoots}${path.join(drive.shots, `${name}.png`)}` : act });
    return readFileSync(path.join(drive.control, "panel"), "utf8");
  },
  /** Counts the page's calls, the Git programs and the CPU of a quiet while. */
  idle: (drive, seconds) => countIdle(drive, Number(seconds || 300)),
  /** What the app would have shown outside its window: file panels, Finder, notifications. */
  outside: (drive) => {
    const lines = ["native.log", "open.log"].map((name) => path.join(drive.control, name)).filter(existsSync);
    return lines.map((file) => readFileSync(file, "utf8").trim()).join("\n") || "nothing";
  },
};

export function parseWalkStep(text) {
  const at = text.indexOf(":");
  const [name, argument] = at < 0 ? [text, ""] : [text.slice(0, at), text.slice(at + 1)];
  if (!Object.hasOwn(STEPS, name)) throw new Error(`no step "${name}"; the steps are ${Object.keys(STEPS).join(", ")}`);
  return { name, argument };
}
