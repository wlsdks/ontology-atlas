#!/usr/bin/env node
/**
 * `pnpm ui:count -- <mockup.html or URL> [...]`: how much one screen shows at once. It counts the
 * text pieces in the window, the words, the pieces holding a figure, the type sizes, text colours
 * and type styles, and the texts that stand more than once. It judges nothing: a draft is compared
 * with the version before it (`.claude/agents/product-designer.md`, "Subtract before you draw").
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const USAGE = "usage: pnpm ui:count -- <mockup.html or URL> [...] [--scope=<selector>] [--width=1440] [--height=900]";

export function parseCountArgs(argv, { cwd = process.cwd() } = {}) {
  const options = { targets: [], scope: "body", width: 1440, height: 900 };
  for (const arg of argv) {
    if (arg === "--") continue;
    const [, key, value] = /^--(scope|width|height)=(.+)$/.exec(arg) ?? [];
    if (key === "scope") options.scope = value;
    else if (key) {
      if (!/^[1-9]\d*$/.test(value)) throw new Error(`--${key} takes a positive integer, got "${value}"`);
      options[key] = Number(value);
    } else if (arg.startsWith("--")) throw new Error(`unknown argument: ${arg}\n${USAGE}`);
    else options.targets.push(targetUrl(arg, cwd));
  }
  if (options.targets.length === 0) throw new Error(USAGE);
  return options;
}

/** A URL as given, or a local page, whose `?query` stays with it. */
function targetUrl(target, cwd) {
  if (/^(https?|file):/.test(target)) return target;
  const [file, query] = target.split("?");
  const full = path.resolve(cwd, file);
  if (!existsSync(full)) throw new Error(`no such page: ${full}`);
  return pathToFileURL(full).href + (query ? `?${query}` : "");
}

/** Every text piece a person can see in the window. Runs in the page. */
export function readPieces(scope) {
  const root = document.querySelector(scope);
  if (!root) return null;
  const pieces = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim().replace(/\s+/g, " ");
    const element = node.parentElement;
    if (!text || element.closest("script, style, noscript")) continue;
    if (!element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const box = range.getBoundingClientRect();
    // A one-pixel box is text for screen readers only.
    if (box.width < 2 || box.height < 2) continue;
    if (box.bottom <= 0 || box.right <= 0 || box.top >= innerHeight || box.left >= innerWidth) continue;
    const { fontSize, fontWeight, fontFamily, color } = getComputedStyle(element);
    pieces.push({ text, size: fontSize, weight: fontWeight, family: fontFamily, colour: color });
  }
  return pieces;
}

export function summarizePieces(pieces) {
  const kinds = (read) => new Set(pieces.map(read)).size;
  const times = new Map();
  for (const { text } of pieces) times.set(text, (times.get(text) ?? 0) + 1);
  return {
    pieces: pieces.length,
    words: pieces.reduce((sum, { text }) => sum + text.split(" ").length, 0),
    withFigure: pieces.filter(({ text }) => /\d/.test(text)).length,
    sizes: kinds((piece) => piece.size),
    colours: kinds((piece) => piece.colour),
    styles: kinds((piece) => [piece.size, piece.weight, piece.family, piece.colour].join("|")),
    repeated: [...times].filter(([text, count]) => count > 1 && text.length > 3).map(([text]) => text),
  };
}

export function formatCount(target, count) {
  const repeats = count.repeated.length > 0 ? `\n  stands more than once: ${count.repeated.join(" · ")}` : "";
  return `${target}\n  ${count.pieces} text pieces · ${count.words} words · ${count.withFigure} with a figure · ${count.sizes} sizes · ${count.colours} colours · ${count.styles} type styles${repeats}`;
}

export async function countScreens({ targets, scope, width, height }) {
  const { chromium } = await import("@playwright/test");
  const browser = await chromium.launch({ headless: true });
  try {
    const counts = [];
    for (const target of targets) {
      const page = await browser.newPage({ viewport: { width, height }, reducedMotion: "reduce" });
      await page.goto(target, { waitUntil: "networkidle" });
      const pieces = await page.evaluate(readPieces, scope);
      await page.close();
      if (pieces === null) throw new Error(`${target} holds nothing matching ${scope}`);
      if (pieces.length === 0) throw new Error(`${target} shows no text in the window`);
      counts.push({ target, count: summarizePieces(pieces) });
    }
    return counts;
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const options = parseCountArgs(process.argv.slice(2), { cwd: process.env.INIT_CWD ?? process.cwd() });
    for (const { target, count } of await countScreens(options)) console.log(formatCount(target, count));
  } catch (error) {
    console.error(`[ui:count] ${error.message}`);
    process.exitCode = 1;
  }
}
