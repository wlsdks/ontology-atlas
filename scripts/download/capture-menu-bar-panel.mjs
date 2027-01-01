#!/usr/bin/env node
/**
 * Pictures the menu bar's panel for the download page: a command that waits, and the same panel once it was allowed.
 * The panel is drawn by macOS, not by a web page, so the hidden app that `pnpm walk` builds draws it, on made-up
 * data alone. No window comes to the screen.
 *
 *   node scripts/walk/walk.mjs build --dir=<folder>
 *   pnpm gateway:panel -- --dir=<folder> [--locales=ko,en] [--out=<scratch folder>]
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";

import { chromium } from "@playwright/test";

import { writeWebp } from "./webp.mjs";

const REPO = path.resolve(import.meta.dirname, "../..");
const { values: args } = parseArgs({ args: process.argv.slice(2).filter((each) => each !== "--"), options: { dir: { type: "string" }, locales: { type: "string", default: "ko,en" }, out: { type: "string" } } });
if (!args.dir) throw new Error("name the folder the walk was built in with --dir");
const DIR = path.resolve(args.dir);
const OUT = path.resolve(REPO, args.out ?? "public/gateway/core");
const QUALITY = 0.8;

const walk = (...asked) => execFileSync(process.execPath, [path.join(REPO, "scripts/walk/walk.mjs"), ...asked, `--dir=${DIR}`], { cwd: REPO, encoding: "utf8" });

const wordsOf = (part, locale) => JSON.parse(readFileSync(path.join(import.meta.dirname, `gateway-capture/${part}/${part}-words.${locale}.json`), "utf8"));

/** The made-up shop: one command waits and three agents work; once allowed, four do. Its computer is the one on the picture of This computer. */
function exampleOf(locale, isAllowed) {
  const { tasks, refund, accounts } = wordsOf("story", locale);
  const session = (task, minutes) => ({ name: tasks[task].title, minutes });
  const working = [session("ship", 6), session("search", 11), session("stock", 24)];
  return {
    language: locale, project: "shop",
    ask: { command: "node scripts/send-mail.mjs refund --to test@shop.example", why: refund.why },
    waits: isAllowed ? [] : [session("refund", 2)], works: isAllowed ? [session("refund", 0), ...working] : working, idle: [],
    plans: [{ agent: "Claude", account: accounts.work, fiveHours: 62, week: 38 }, { agent: "Codex", fiveHours: 21, week: 12 }],
    mac: {
      busyCores: 14.4, cores: 18, usedGigabytes: 33.7, gigabytes: 64, diskGigabytes: 994, freeGigabytes: 318, celsius: 71, fan: 2900,
      holders: [{ name: "Claude Code", cores: 14, gigabytes: 7.6 }], ports: [{ port: 5173, program: "vite.js", folder: "shop" }],
    },
  };
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
try {
  for (const locale of args.locales.split(",")) {
    const walker = `panel-${locale}`;
    walk("start", walker, `--lang=${locale}`);
    try {
      const shots = path.join(DIR, "walkers", walker, "shots");
      const files = Object.fromEntries([false, true].map((isAllowed) => {
        const file = path.join(DIR, "walkers", walker, `example-${isAllowed}.json`);
        writeFileSync(file, JSON.stringify(exampleOf(locale, isAllowed)));
        return [isAllowed, file];
      }));
      const told = walk("do", walker, "settle", `panel:example:${files.false}`, "wait:2", "panel:shot:asks");
      walk("do", walker, `panel:press:${wordsOf("core", locale).allowOnce}`, "wait:1", `panel:example-later:${files.true}`, "wait:2", "panel:shot:allowed");
      for (const moment of ["asks", "allowed"]) await writeWebp(browser, readFileSync(path.join(shots, `${moment}.png`)), path.join(OUT, `panel-${moment}.${locale}.webp`), QUALITY);
      console.log(`captured the menu bar's panel (${locale}); \`PANEL\` in lib/core/menu-bar.ts holds these places:\n${[...new Set(told.split("\n").filter((line) => /high|@8,(?:8|195),|AllowOnce/.test(line)))].join("\n")}`);
    } finally {
      walk("stop", walker);
    }
  }
} finally {
  await browser.close();
}
for (const mark of ["working", "needs-you"]) copyFileSync(path.join(REPO, `src-tauri/icons/menu-bar/${mark}.png`), path.join(OUT, `mark-${mark}.png`));
