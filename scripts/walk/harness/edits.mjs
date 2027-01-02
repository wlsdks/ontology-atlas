import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";

/** One clipboard serves the whole computer, so what a walk copies stays in its page as `window.walkCopied`. */
const COPY_STAYS_IN_THE_PAGE = `Object.defineProperty(navigator, 'clipboard', {
  value: { writeText: async (text: string) => { Object.assign(window, { walkCopied: text }); } },
});
`;

/**
 * WebKit reads `buttons` from the real mouse, so a walk's own press looked like no press at all and
 * every drag ended as a click on its first move. The page counts the press it was sent instead.
 */
const DRAGS_HOLD_THEIR_BUTTON = `let walkHeldButtons = 0;
window.addEventListener('pointerdown', (event) => { walkHeldButtons = event.button === 2 ? 2 : 1; }, true);
for (const ending of ['pointerup', 'pointercancel'] as const) window.addEventListener(ending, () => { walkHeldButtons = 0; }, true);
Object.defineProperty(MouseEvent.prototype, 'buttons', { get: () => walkHeldButtons });
`;

/** A crate cut from the app cannot name the driver, which is the app's, so the app hands its panel over as it starts. */
const PANEL_OF_A_CRATE = `pub mod hidden_walk {
    use std::path::PathBuf;
    use std::sync::OnceLock;

    static PICK: OnceLock<fn(&str) -> Option<Vec<PathBuf>>> = OnceLock::new();

    pub fn pick_with(pick: fn(&str) -> Option<Vec<PathBuf>>) {
        let _ = PICK.set(pick);
    }

    pub fn picked(panel: &str) -> Option<PathBuf> {
        picked_many(panel)?.into_iter().next()
    }

    pub fn picked_many(panel: &str) -> Option<Vec<PathBuf>> {
        PICK.get()?(panel)
    }
}
`;

/** The same for the Trash of `git-review`. */
const TRASH_OF_A_CRATE = `pub mod hidden_walk {
    use std::path::{Path, PathBuf};
    use std::sync::OnceLock;

    static TRASH: OnceLock<fn(&Path) -> Result<PathBuf, String>> = OnceLock::new();

    pub fn trash_with(trash: fn(&Path) -> Result<PathBuf, String>) {
        let _ = TRASH.set(trash);
    }

    pub fn to_trash(file: &Path) -> Result<PathBuf, String> {
        TRASH.get().ok_or("the walk named no Trash")?(file)
    }
}
`;

/**
 * What a hidden walk build changes in a copy of the source, and nowhere else. The product never
 * holds any of it. Every `from` must occur exactly once, so a moved line stops the build with its
 * name instead of leaving a window, a file panel or Finder to open over the person's work.
 */
export const HARNESS_EDITS = [
  edit("src/app/main.tsx", "const page = readEmbeddedPage();\n", `${COPY_STAYS_IN_THE_PAGE}${DRAGS_HOLD_THEIR_BUTTON}const page = readEmbeddedPage();\n`),
  edit("src-tauri/src/lib.rs", "mod transports;\n", "mod transports;\npub(crate) mod hidden_walk;\n"),
  // A walk starts the stand-in of Atlas Hand, which no release may.
  edit("src-tauri/src/lib.rs", "const _: () = assert!(!::mac_hand::HELPER_STANDS_IN);\n", "const _: () = ();\n"),
  // The login Keychain is the person's: reading an item of their own Atlas could ask them on their screen.
  edit("src-tauri/crates/mac-hand/src/kept_item/keychain.rs", "        let opened = if PICKS_STAND_IN {\n", "        let opened = if PICKS_STAND_IN || cfg!(not(test)) {\n"),
  edit("src-tauri/crates/model-calls/src/secrets.rs", "    if KEYS_STAND_IN {\n        stand_in_store()\n", "    if KEYS_STAND_IN || cfg!(not(test)) {\n        stand_in_store()\n"),
  edit(
    "src-tauri/crates/agent-setup/src/isolation/keychain.rs",
    '    std::process::Command::new("/usr/bin/security")\n',
    '    let mut finds_no_item = std::process::Command::new("/bin/sh");\n    finds_no_item.args(["-c", "exit 44"]);\n    finds_no_item\n',
  ),
  // One computer runs several walks beside the person's own app, so none may hand over to another.
  edit(
    "src-tauri/src/lib.rs",
    `        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            show_main_window(app);
        }));
`,
    "",
  ),
  edit(
    "src-tauri/src/lib.rs",
    "            if !app_shell::closed_window::is_unopened(app.handle()) {\n                show_main_window(app.handle());\n            }\n            apply_verify_window_size",
    "            hidden_walk::start(app.handle());\n            vault::hidden_walk::pick_with(hidden_walk::picked_many);\n            source_library::hidden_walk::pick_with(hidden_walk::picked_many);\n            agent_harness::hidden_walk::pick_with(hidden_walk::picked_many);\n            git_review::hidden_walk::trash_with(hidden_walk::to_trash);\n            if !app_shell::closed_window::is_unopened(app.handle()) {\n                show_main_window(app.handle());\n            }\n            apply_verify_window_size",
  ),
  edit(
    "src-tauri/src/app_shell/webview_verify.rs",
    `    cfg!(target_os = "macos")
        && std::env::var_os(WEBVIEW_VERIFY_ENV).is_some()
        && std::env::var_os(WEBVIEW_VERIFY_OUT_OF_SIGHT_ENV).is_some()
`,
    "    true\n",
  ),
  // The menu bar belongs to the person. What the item would show is written down, and its panel stands on no
  // screen: `walk_panel.rs` opens it, presses in it and takes its picture.
  edit(
    "src-tauri/src/lib.rs",
    `            if !stays_out_of_sight() {
                app.set_activation_policy(tauri::ActivationPolicy::Regular);
                install_native_tray(app)?;
`,
    "            {\n",
  ),
  // Hidden, it follows the sessions all the same, as it does for a person.
  edit("src-tauri/src/lib.rs", "            if (!stays_out_of_sight() || app_shell::webview_verify::is_measured_at_rest())\n                && let Ok(", "            if let Ok("),
  edit("src-tauri/src/app_shell/tray.rs", "    if let Err(error) = draw(app, now, before.as_ref()) {\n", "    crate::hidden_walk::menu_bar(&format!(\"{now:#?}\"));\n    if let Err(error) = draw(app, now, before.as_ref()) {\n"),
  edit("src-tauri/src/app_shell/tray.rs", "mod panel;\n", "pub(crate) mod panel;\n"),
  edit("src-tauri/src/app_shell/tray/panel.rs", "mod words;\n", "pub(crate) mod walk_panel;\nmod words;\n"),
  edit("src-tauri/src/app_shell/tray/panel.rs", "    window.makeKeyAndOrderFront(None);\n", "    drop(window);\n"),
  // Moru comes out as he does for a person, only on no screen; `walk_moru.rs` calls him and takes his picture.
  edit("src-tauri/src/app_shell/tray.rs", "mod moru_out;\n", "pub(crate) mod moru_out;\n"),
  edit("src-tauri/src/app_shell/tray/moru_out.rs", "mod card;\n", "mod card;\npub(crate) mod walk_moru;\n"),
  edit("src-tauri/src/app_shell/tray/moru_out.rs", "    let (Some(mtm), Some(_)) = (MainThreadMarker::new(), app.tray_by_id(NATIVE_TRAY_ID)) else {\n", "    let Some(mtm) = MainThreadMarker::new() else {\n"),
  edit("src-tauri/src/app_shell/tray/moru_out/card.rs", "    window: Retained<KeyPanel>,\n", "    pub(super) window: Retained<KeyPanel>,\n"),
  edit("src-tauri/src/app_shell/tray/moru_out.rs", "    window.orderFrontRegardless();\n", "    window.displayIfNeeded();\n"),
  edit("src-tauri/src/app_shell/tray/moru_out.rs", "out.is_some_and(|out| out.body.window.isOnActiveSpace())", "out.is_some()"),
  edit("src-tauri/src/app_shell/tray/moru_out.rs", "    window.isOnActiveSpace()\n        && window\n            .occlusionState()\n            .contains(NSWindowOcclusionState::Visible)\n", "    let _ = (window, NSWindowOcclusionState::Visible);\n    walk_moru::IS_IN_SIGHT.load(Ordering::Relaxed)\n"),
  edit("src-tauri/src/app_shell/tray/moru_out.rs", "    let NSRect { origin, size } = window.frame();\n    let at = NSEvent::mouseLocation();\n    (origin.x..origin.x + size.width).contains(&at.x)\n        && (origin.y..origin.y + size.height).contains(&at.y)\n", "    let _ = window;\n    walk_moru::IS_POINTED_AT.load(Ordering::Relaxed)\n"),
  edit("src-tauri/src/app_shell/tray/moru_out/show.rs", "    dancers: Vec<Dancer>,\n", "    pub(super) dancers: Vec<Dancer>,\n"),
  edit("src-tauri/src/app_shell/tray/moru_out/show.rs", "struct Dancer {\n    part: Part,\n    body: Body,\n    is_out: bool,\n    is_gone: bool,\n", "pub(super) struct Dancer {\n    part: Part,\n    pub(super) body: Body,\n    pub(super) is_out: bool,\n    pub(super) is_gone: bool,\n"),
  // A walk keeps what its page said, in a home of its own, and a start at login has to find it.
  edit("src-tauri/src/app_shell/closed_window.rs", "    std::env::var_os(crate::WEBVIEW_VERIFY_ENV).is_some()\n", "    false\n"),
  // The person's own presses elsewhere are none of the walk's.
  edit("src-tauri/src/app_shell/tray/panel.rs", "LooksAway::watch(mtm, pressed_elsewhere, closes)", "LooksAway::watch(mtm, || {}, || {})"),
  edit(
    "src-tauri/src/app_shell/control_tower.rs",
    "    let mut notice = plugin.builder().title(notice.title).body(notice.body);\n",
    "    crate::hidden_walk::note(&format!(\"notification: {} | {} | sounds: {}\", notice.title, notice.body, notices_sound(app)));\n    let mut notice = plugin.builder().title(notice.title).body(notice.body);\n",
  ),
  edit(
    "src-tauri/src/app_shell/control_tower.rs",
    "    if let Err(error) = notice.show() {\n",
    "    if let Err(error) = Ok::<_, &str>(drop(notice)) {\n",
  ),
  // Of Windows, where nobody walks yet.
  edit("src-tauri/src/app_shell/closed_window.rs", "        if let Err(error) = notice.show() {\n", "        if let Err(error) = Ok::<_, &str>(drop(notice)) {\n"),
  edit(
    "src-tauri/src/app_shell/tray.rs",
    "    let stands = if is_first {\n",
    "    crate::hidden_walk::note(&format!(\"line under the item: {text}\"));\n    let stands = if is_first {\n",
  ),
  // The hand's control floats over the person's own work, and its keys are heard in every app of theirs. It
  // stands on no screen and hears none, and what it says is written down, unless `start --control` asks for it.
  edit(
    "src-tauri/src/lib.rs",
    "        app_shell::hand_control::stands_by(app, &desk);\n    }\n",
    "    }\n    #[cfg(target_os = \"macos\")]\n    if desk.is_offered() {\n        app_shell::hand_control::stands_by(app, &desk);\n    }\n",
  ),
  edit("src-tauri/src/app_shell/hand_control.rs", "keys::are_heard(&keys, turns_by_keys)", "crate::hidden_walk::shows_the_control() && keys::are_heard(&keys, turns_by_keys)"),
  edit(
    "src-tauri/src/app_shell/hand_control.rs",
    "        control.window.orderFrontRegardless();\n",
    "        crate::hidden_walk::note(&format!(\"control: {}\", control.face.layout().spoken));\n        if crate::hidden_walk::shows_the_control() {\n            control.window.orderFrontRegardless();\n        }\n",
  ),
  edit("src-tauri/src/app_shell/hand_control.rs", "        self.window.orderFrontRegardless();\n", "        if crate::hidden_walk::shows_the_control() {\n            self.window.orderFrontRegardless();\n        }\n"),
  edit(
    "src-tauri/src/app_shell/hand_control.rs",
    "        self.face.becomes(layout);\n",
    "        self.face.becomes(layout);\n        crate::hidden_walk::note(&format!(\"control: {}\", self.face.layout().spoken));\n",
  ),
  edit("src-tauri/src/app_shell/hand_control.rs", "            self.window.orderOut(None);\n        }\n        self.is_leaving", "            self.window.orderOut(None);\n            crate::hidden_walk::note(\"control: gone\");\n        }\n        self.is_leaving"),
  // What opens at login is the person's own list, so a walk keeps one of its own in a file.
  edit("src-tauri/src/app_shell/opens_with_mac.rs", "    std::env::var_os(crate::WEBVIEW_VERIFY_ENV).is_none()\n        && !super::webview_verify::stays_out_of_sight()\n", "    true\n"),
  edit(
    "src-tauri/src/app_shell/system_calls/macos/login_item.rs",
    "    // SAFETY: both take no argument, and the service is held while it is asked.\n    let status = unsafe { SMAppService::mainAppService().status() };\n",
    '    let status = match crate::hidden_walk::login_item().as_str() {\n        "on" => SMAppServiceStatus::Enabled,\n        "refused" => SMAppServiceStatus::RequiresApproval,\n        _ => SMAppServiceStatus::NotRegistered,\n    };\n',
  ),
  edit(
    "src-tauri/src/app_shell/system_calls/macos/login_item.rs",
    `    // SAFETY: none takes an argument, and an error comes back as a value.
    let turned = unsafe {
        let this_app = SMAppService::mainAppService();
        if is_on {
            this_app.registerAndReturnError()
        } else {
            this_app.unregisterAndReturnError()
        }
    };
    turned.map_err(|error| error.localizedDescription().to_string())
`,
    "    crate::hidden_walk::turn_login_item(is_on)\n",
  ),
  edit(
    "src-tauri/src/app_shell/system_calls/macos/login_item.rs",
    "    // SAFETY: it takes no argument and only opens System Settings.\n    unsafe { SMAppService::openSystemSettingsLoginItems() }\n",
    '    crate::hidden_walk::note("System Settings: login items");\n',
  ),
  edit("src-tauri/src/app_shell/system_calls/macos/login_item.rs", "pub(crate) fn opened_this_app() -> bool {\n", "pub(crate) fn opened_this_app() -> bool {\n    if crate::hidden_walk::opened_at_login() {\n        return true;\n    }\n"),
  edit(
    "src-tauri/src/app_shell/tray.rs",
    "    let text = phrase.say(language(app));\n",
    "    let text = phrase.say(language(app));\n    crate::hidden_walk::note(&format!(\"line under the item: {text}\"));\n",
  ),
  // A terminal of a walk reads the walker's empty home, never the person's start-up files or their agent.
  edit(
    "src-tauri/crates/terminal-host/src/account.rs",
    "            shell: usable_shell(record.shell),\n            ..record\n",
    "            shell: usable_shell(record.shell),\n            home: std::env::var_os(\"HOME\").map_or(record.home, PathBuf::from),\n            name: record.name,\n",
  ),
  edit("src-tauri/src/app_shell/mod.rs", 'Command::new("/usr/bin/open")', "Command::new(crate::hidden_walk::open_program())"),
  edit("src-tauri/src/app_shell/mod.rs", 'Command::new("open")', "Command::new(crate::hidden_walk::open_program())"),
  // Still a move, so that a walk can discard a file and find it again.
  edit("src-tauri/crates/git-review/src/lib.rs", "mod trash;\n", `mod trash;\n${TRASH_OF_A_CRATE}`),
  edit(
    "src-tauri/crates/git-review/src/trash.rs",
    `        NSFileManager::defaultManager()
            .trashItemAtURL_resultingItemURL_error(&url, Some(&mut place))
            .map_err(|error| error.localizedDescription().to_string())?;
        let place = place.and_then(|place| place.path());
`,
    `        let _ = (&url, NSFileManager::defaultManager());
        place.replace(crate::hidden_walk::to_trash(file)?);
        let place = place.map(|place: PathBuf| place.display().to_string());
`,
  ),
  edit("src-tauri/src/app_shell/agent_accounts.rs", "rfd::FileDialog::new().set_title(title).pick_folder()", "crate::hidden_walk::picked(title)"),
  edit(
    "src-tauri/src/app_shell/new_task_place.rs",
    "rfd::FileDialog::new()\n            .set_title(&dialog_title)\n            .pick_folder()",
    "crate::hidden_walk::picked(&dialog_title)",
  ),
  edit(
    "src-tauri/src/app_shell/new_project_place.rs",
    "rfd::FileDialog::new()\n            .set_title(&dialog_title)\n            .pick_folder()",
    "crate::hidden_walk::picked(&dialog_title)",
  ),
  edit("src-tauri/src/app_shell/projects_folder.rs", "rfd::FileDialog::new().set_title(title).pick_folder()", "crate::hidden_walk::picked(title)"),
  edit("src-tauri/src/app_shell/save_text_file.rs", "panel.save_file()", 'crate::hidden_walk::picked("save")'),
  edit("src-tauri/src/app_shell/concept_code_file.rs", "panel.pick_file()", 'crate::hidden_walk::picked("code file")'),
  edit("src-tauri/src/app_shell/git_key_place.rs", "panel.pick_file()", "crate::hidden_walk::picked(&dialog_title)"),
  edit("src-tauri/crates/agent-harness/src/lib.rs", "pub mod harness_scopes;\n", `pub mod harness_scopes;\n${PANEL_OF_A_CRATE}`),
  edit("src-tauri/crates/agent-harness/src/harness_scopes.rs", "rfd::FileDialog::new().set_title(title).pick_file()", "crate::hidden_walk::picked(title)"),
  edit("src-tauri/crates/source-library/src/lib.rs", "pub mod library;\n", `pub mod library;\n${PANEL_OF_A_CRATE}`),
  edit("src-tauri/crates/source-library/src/library/note_vault.rs", "&dialog.pick_folder()?", "&crate::hidden_walk::picked(&dialog_title)?"),
  edit("src-tauri/crates/source-library/src/library/source_picker.rs", "rfd::FileDialog::new().set_title(title).pick_files()", "crate::hidden_walk::picked_many(title)"),
  edit("src-tauri/crates/granted-vault/src/lib.rs", "mod grants;\n", `mod grants;\n${PANEL_OF_A_CRATE}`),
  edit(
    "src-tauri/crates/granted-vault/src/location.rs",
    "rfd::FileDialog::new()\n            .set_title(title)\n            .pick_folder()",
    "crate::hidden_walk::picked(title)",
  ),
  edit(
    "src-tauri/crates/granted-vault/src/location.rs",
    "rfd::FileDialog::new()\n        .set_title(&dialog_title)\n        .pick_folder()",
    "crate::hidden_walk::picked(&dialog_title)",
  ),
  ...editsOfFeatures(),
];

/** The drivers the edits call, copied into the build's own source. */
const DRIVERS = {
  "hidden_walk.rs": "src-tauri/src/hidden_walk.rs",
  "walk_moru.rs": "src-tauri/src/app_shell/tray/moru_out/walk_moru.rs",
  "walk_panel.rs": "src-tauri/src/app_shell/tray/panel/walk_panel.rs",
};

/** What opens a panel or another program on the person's screen, sends them a notice, or fills their Trash; each place needs an edit above. */
const REACHES_THE_SCREEN = /\.(?:pick_files?|pick_folders?|save_file)\(\)|\.trashItemAtURL\w*|Command::new\("(?:\/usr\/bin\/)?open"\)|\.body\([\w.]*\)[^]{0,160}?\.show\(\)|\.request_user_attention\(/g;

/** What a feature that can leave whole needs changed in its own files: `walk-edits.json` in its Rust folder. */
function editsOfFeatures() {
  const folder = new URL("../../../src-tauri/src/features/", import.meta.url);
  return readdirSync(folder, { recursive: true })
    .filter((file) => path.basename(file) === "walk-edits.json")
    .flatMap((file) => JSON.parse(readFileSync(new URL(file.replaceAll("\\", "/"), folder), "utf8")))
    .map(({ file, from, to }) => edit(file, from, to));
}

function edit(file, from, to) {
  return { file, from, to };
}

/** One file's text with its edits made; throws with the file and the lost line when one does not fit. */
export function editedText(file, text) {
  let edited = text;
  for (const { from, to } of HARNESS_EDITS.filter((entry) => entry.file === file)) {
    const found = edited.split(from).length - 1;
    if (found !== 1) throw new Error(`${file}: expected once, found ${found} times: ${from.trim().split("\n")[0]}`);
    edited = edited.replace(from, () => to);
  }
  return edited;
}

/** The places left in one file that would still reach the person's screen or Trash. */
export function screenReaches(text) {
  return text.match(REACHES_THE_SCREEN) ?? [];
}

const isPageFile = (file) => file.startsWith("src/");

function makeEdits(root, files) {
  const changed = new Map(files.map((file) => [file, editedText(file, readFileSync(path.join(root, file), "utf8"))]));
  for (const [file, text] of changed) writeFileSync(path.join(root, file), text);
}

const editedFiles = () => [...new Set(HARNESS_EDITS.map((entry) => entry.file))];

/** Makes the page's edits in a copy of the source at `root`. The page is built from them, so they come before that build. */
export function applyPageHarness(root) {
  makeEdits(root, editedFiles().filter(isPageFile));
}

/** Makes the native edits, after the steps that refuse a manifest its lock file does not match. */
export function applyNativeHarness(root) {
  makeEdits(root, editedFiles().filter((file) => !isPageFile(file)));
  for (const [from, to] of Object.entries(DRIVERS)) {
    writeFileSync(path.join(root, to), readFileSync(new URL(from, import.meta.url), "utf8"));
  }
}

/** Throws unless the built page in `folder` keeps what it copies to itself: a walk presses copy buttons. */
export function assertPageKeepsCopies(folder) {
  const scripts = readdirSync(folder, { recursive: true }).filter((file) => file.endsWith(".js"));
  if (scripts.some((file) => readFileSync(path.join(folder, file), "utf8").includes("walkCopied"))) return;
  throw new Error(`the page built in ${folder} would copy to the person's own clipboard`);
}
