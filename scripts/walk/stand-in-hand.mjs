#!/usr/bin/env node
/**
 * The helper "Atlas Hand" for `pnpm walk` and for a computer without a signing certificate: speaks the
 * same lines over the same socket and touches no app. Whatever app is asked for shows one invented list
 * with a field, "Add", "Nothing" (which changes nothing) and "Slow" (which takes five seconds, for a stop).
 *
 *   ATLAS_HAND_STAND_IN="$PWD/scripts/walk/stand-in-hand.mjs"   while the app is built
 *
 * Only an app that was built with that variable starts it, and packaging refuses such an app
 * (`scripts/packaging/check-shipped-program.mjs`).
 *
 * `stand-in/hand.json` in the home folder says what macOS would: `{"permission":"off","inFront":true}`.
 * It is read anew for each ask. A `"permission":"ask first"` becomes "allowed" with the first ask that lets
 * macOS prompt, and is "this_app_not" for one that does not. Each line it hears goes to `stand-in/hand-heard.log` there.
 */
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import path from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const RESTS_AFTER_MS = 60_000;
const LOOKS_AT_THE_FRONT_EVERY_MS = 250;
const SLOW_MS = 5_000;
const FIELD = 3;

/** Answers what `hear` is given, as the helper does: one act after another, and a stop or a call back at once. */
export function standInHand({ say, settings, build, end = () => {}, later = setTimeout, now = Date.now }) {
  const apps = new Map();
  const waiting = [];
  let last = -1;
  let stoppedBelow = 0;
  let atWork = null;
  let hasPrompted = false;
  const permitted = (prompts = false) => {
    const { permission = "allowed" } = settings();
    if (permission !== "ask first") return permission;
    hasPrompted ||= prompts;
    return hasPrompted ? "allowed" : "this_app_not";
  };
  const toldFront = new Map();

  say({ v: 1, hello: "atlas-hand", build });

  const appOf = ({ id }) => apps.get(id) ?? apps.set(id, { field: "", rows: ["Milk"], next: 20 }).get(id);
  const part = (id, depth, role, name, value) => ({ id, depth, role, name, ...(value === undefined ? {} : { value }), whole: true });
  const partsOf = (app) => [
    part(1, 0, "Window", "Groceries"),
    part(FIELD, 1, "TextField", "New item", app.field),
    part(4, 1, "Button", "Add"),
    part(5, 1, "Button", "Nothing"),
    part(6, 1, "Button", "Slow"),
    ...app.rows.map((row, at) => part(10 + at, 1, "StaticText", "", row)),
  ];
  const lookOf = (app) => ({ parts: partsOf(app), cut_short: false, covered: false });
  const text = (parts) => parts.map(({ id, depth, role, name, value }) =>
    `${"  ".repeat(depth)}${id} ${role}${name ? ` ${JSON.stringify(name)}` : ""}${value === undefined ? "" : ` = ${JSON.stringify(value)}`}\n`).join("");
  const refuse = (id, why) => say({ id, told: "refused", why });

  const acted = (id, app, before, began, meant, asAsked) => {
    const look = lookOf(app);
    const was = new Set(before.parts.map((one) => JSON.stringify(one)));
    const changed = look.parts.filter((one) => !was.has(JSON.stringify(one)));
    const added = changed.filter((one) => !before.parts.some(({ id: known }) => known === one.id));
    say({
      id, told: "act", text: changed.map((one) => `new: ${text([{ ...one, depth: 0 }])}`).join(""),
      seen: {
        outcome: changed.length ? "changed" : "nothing_changed", as_asked: asAsked, part: meant, new: added,
        after: look, still_changing: false, came_forward: false, took_ms: now() - began,
      },
    });
  };

  const act = ({ id, app: copy, requirement, act: wanted, while_in_front: whileInFront }, done) => {
    const { inFront = false } = settings();
    if (id < stoppedBelow) return done(refuse(id, "stopped"));
    if (permitted() !== "allowed") return done(refuse(id, "permission_off"));
    if (!requirement) return done(refuse(id, "not_the_picked"));
    if (inFront && !whileInFront) return done(refuse(id, "in_front"));
    const app = appOf(copy);
    const before = lookOf(app);
    const began = now();
    const name = wanted.part?.name;
    const meant = before.parts.find((one) => (one.name === name || one.value === name) && (wanted.part.id ?? one.id) === one.id);
    if (wanted.part && !meant) return done(refuse(id, "gone"));
    const finish = (asAsked = { is: "no_end" }) => done(acted(id, app, before, began, meant?.id ?? null, asAsked));
    if (wanted.act === "write" || wanted.act === "set") {
      if (meant.id !== FIELD) return done(refuse(id, "not_offered"));
      app.field = wanted.text ?? wanted.to;
      return finish({ is: "so" });
    }
    if (wanted.act !== "press") return finish();
    if (name === "Slow") return later(finish, SLOW_MS);
    if (name === "Add" && app.field) {
      app.rows.push(app.field);
      app.field = "";
    }
    return finish();
  };

  const next = () => {
    if (atWork !== null || waiting.length === 0) return;
    const ask = waiting.shift();
    atWork = ask.id;
    const done = () => {
      atWork = null;
      next();
    };
    if (ask.ask === "act") act(ask, done);
    else {
      if (ask.ask === "permission") say({ id: ask.id, told: "permission", is: permitted(ask.prompts) });
      else if (permitted() !== "allowed") refuse(ask.id, "permission_off");
      else if (!ask.requirement) refuse(ask.id, "not_the_picked");
      else {
        const look = lookOf(appOf(ask.app));
        say({ id: ask.id, told: "look", text: text(look.parts), look });
      }
      done();
    }
  };

  return {
    hear(ask) {
      if (!Number.isInteger(ask?.id) || ask.id <= last || !["permission", "look", "act", "stop", "call_back"].includes(ask.ask)) return end();
      last = ask.id;
      if (ask.ask === "stop") {
        stoppedBelow = ask.id;
        say({ id: ask.id, told: "stopped", sent: atWork });
      } else if (ask.ask === "call_back") {
        const at = waiting.findIndex(({ id }) => id === ask.act);
        if (at >= 0) refuse(waiting.splice(at, 1)[0].id, "stopped");
        say({ id: ask.id, told: "stopped", sent: atWork === ask.act ? atWork : null });
      } else {
        waiting.push(ask);
        next();
      }
    },
    /** To be called now and then: says when the person came to an app it has worked, or left it. */
    looksAtTheFront() {
      const is = settings().inFront ?? false;
      for (const app of apps.keys()) {
        if ((toldFront.get(app) ?? false) !== is) say({ note: "in_front", app, is });
        toldFront.set(app, is);
      }
    },
  };
}

/** The version the real helper says: the one of the app. */
export function appVersion(root) {
  const manifest = readFileSync(path.join(root, "src-tauri/Cargo.toml"), "utf8");
  return /^version = "([^"]+)"$/m.exec(manifest)[1];
}

/** A program a walk's app can start though it finds no Node on its path. */
export function installStandInHand(folder) {
  mkdirSync(folder, { recursive: true });
  const program = path.join(folder, "stand-in-hand");
  writeFileSync(program, `#!/bin/sh\nexec '${process.execPath}' '${fileURLToPath(import.meta.url)}' "$@"\n`, { mode: 0o755 });
  return program;
}

function main(place) {
  const folder = path.join(process.env.HOME, "stand-in");
  mkdirSync(folder, { recursive: true });
  const settings = () => {
    try {
      return JSON.parse(readFileSync(path.join(folder, "hand.json"), "utf8"));
    } catch {
      return {};
    }
  };
  const socket = connect(place);
  const end = () => process.exit(0);
  socket.on("error", (error) => {
    console.error(`stand-in-hand: ${error.message}`);
    process.exit(1);
  });
  socket.on("close", end);
  socket.on("connect", () => {
    const build = appVersion(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."));
    const hand = standInHand({ say: (line) => socket.write(`${JSON.stringify(line)}\n`), settings, build, end });
    let rests = setTimeout(end, RESTS_AFTER_MS);
    setInterval(() => hand.looksAtTheFront(), LOOKS_AT_THE_FRONT_EVERY_MS);
    createInterface({ input: socket }).on("line", (line) => {
      appendFileSync(path.join(folder, "hand-heard.log"), `${line}\n`);
      clearTimeout(rests);
      rests = setTimeout(end, RESTS_AFTER_MS);
      try {
        hand.hear(JSON.parse(line));
      } catch {
        end();
      }
    });
  });
}

if (import.meta.main) {
  if (process.argv.length === 3) main(process.argv[2]);
  else {
    console.error("usage: stand-in-hand.mjs <socket>");
    process.exitCode = 1;
  }
}
