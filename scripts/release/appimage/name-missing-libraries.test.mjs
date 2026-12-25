/**
 * The library check the AppImage runs before the app: what it says, with which command, and that it
 * stays silent when nothing is missing. The app is a stand-in that prints what the loader prints.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const HOOK = join(dirname(fileURLToPath(import.meta.url)), "name-missing-libraries.sh");
/** All the check may run, so no dialog program of this computer opens a window during the test. */
const TOOLS = ["bash", "cat", "dirname", "env", "readlink", "sed", "sort"];
const folders = [];
after(() => folders.forEach((folder) => rmSync(folder, { recursive: true, force: true })));

const UBUNTU = 'ID=ubuntu\nID_LIKE="debian"\n';
const FEDORA = "ID=fedora\n";
const PRESENT = "\tlibEGL.so.1 => /usr/lib/x86_64-linux-gnu/libEGL.so.1 (0x00007f00)";
const missing = (library) => `\t${library} => not found`;
const NO_GLES = "ERROR: ld.so: object 'libGLESv2.so.2' from LD_PRELOAD cannot be preloaded (cannot open shared object file): ignored.";

function script(path, text) {
  writeFileSync(path, `#!/usr/bin/env bash\n${text}\n`);
  chmodSync(path, 0o755);
}

/** Runs an AppRun like linuxdeploy's over an app whose loader prints `loaderLines`. */
function run(loaderLines, osRelease, dialogs = []) {
  const folder = mkdtempSync(join(tmpdir(), "atlas-appimage-"));
  folders.push(folder);
  mkdirSync(join(folder, "usr/bin"), { recursive: true });
  mkdirSync(join(folder, "tools"));
  for (const tool of TOOLS) symlinkSync(["/usr/bin", "/bin"].map((bin) => join(bin, tool)).find((path) => existsSync(path)), join(folder, "tools", tool));
  copyFileSync(HOOK, join(folder, "hook.sh"));
  writeFileSync(join(folder, "os-release"), osRelease);
  script(join(folder, "usr/bin/ontology-atlas"), `[ -n "$LD_TRACE_LOADED_OBJECTS" ] || exit 9\ncat <<'LINES'\n${loaderLines.join("\n")}\nLINES`);
  for (const dialog of dialogs) script(join(folder, "tools", dialog), `printf '%s\\n' "$@" > "${folder}/shown-${dialog}"`);
  script(join(folder, "AppRun"), `set -e\nthis_dir="$(cd "$(dirname "$0")" && pwd)"\nsource "$this_dir/hook.sh"\necho started`);
  const result = spawnSync(join(folder, "AppRun"), {
    encoding: "utf8",
    env: { PATH: join(folder, "tools"), ATLAS_OS_RELEASE: join(folder, "os-release") },
  });
  const shown = (dialog) => spawnSync("cat", [join(folder, `shown-${dialog}`)], { encoding: "utf8" }).stdout;
  return { ...result, shown };
}

test("starts the app without a word when the loader finds everything", () => {
  const { status, stdout, stderr } = run([PRESENT], UBUNTU);
  assert.deepEqual([status, stdout, stderr], [0, "started\n", ""]);
});

test("names the file and Ubuntu's command, and does not start the app", () => {
  const { status, stdout, stderr } = run([PRESENT, missing("libEGL.so.1")], UBUNTU, ["zenity"]);
  assert.equal(status, 127);
  assert.equal(stdout, "");
  assert.match(stderr, /^libEGL\.so\.1$/m);
  assert.match(stderr, /^sudo apt install libegl1$/m);
});

test("names a library the web view opens only while it runs", () => {
  const { status, stderr } = run([NO_GLES, PRESENT], UBUNTU, ["zenity"]);
  assert.equal(status, 127);
  assert.match(stderr, /^sudo apt install libgles2$/m);
});

test("asks an rpm system for the file itself, each file once", () => {
  const { stderr } = run([missing("libEGL.so.1"), missing("libEGL.so.1"), missing("libother.so.3")], FEDORA, ["zenity"]);
  assert.match(stderr, /^sudo dnf install 'libEGL\.so\.1\(\)\(64bit\)' 'libother\.so\.3\(\)\(64bit\)'$/m);
});

test("gives no command it cannot stand behind", () => {
  for (const [lines, system] of [[[missing("libother.so.3")], UBUNTU], [[missing("libEGL.so.1")], "ID=arch\n"], [[missing("libEGL.so.1")], ""]]) {
    const { status, stderr } = run(lines, system, ["zenity"]);
    assert.equal(status, 127);
    assert.doesNotMatch(stderr, /sudo/);
  }
});

test("shows somebody who opened an icon a window, in the first program the computer has", () => {
  const { shown } = run([missing("libEGL.so.1")], UBUNTU, ["kdialog", "notify-send"]);
  assert.match(shown("kdialog"), /libEGL\.so\.1/);
  assert.equal(shown("notify-send"), "");
});
