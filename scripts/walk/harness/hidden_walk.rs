//! Drives the app's own window for a usability walk, with no pointer, keyboard, screen or focus of
//! the person's. It lives only in a walk build (`scripts/walk/`), never in the product.
//!
//! One file at a time asks for one act: `cmd.json` in `WALK_DIR`, answered by `out-<id>.json`.
#![allow(unsafe_code, unused_imports, dead_code, clippy::all, clippy::pedantic)]
use std::io::Write;
use std::path::PathBuf;
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, Instant};

use objc2::runtime::{AnyObject, Bool};
use objc2::{class, msg_send};
use objc2_foundation::{NSPoint, NSRange, NSRect, NSString};
use tauri::Manager;

static DIR: LazyLock<String> =
    LazyLock::new(|| std::env::var("WALK_DIR").expect("a walk build runs only under pnpm walk"));

/// Stands in for macOS's `open`: a script that writes down what would have opened.
pub fn open_program() -> String {
    format!("{}/open", *DIR)
}

/// Writes down what the app would have shown outside its window.
pub fn note(line: &str) {
    let path = format!("{}/native.log", *DIR);
    if let Ok(mut file) = std::fs::OpenOptions::new().create(true).append(true).open(path) {
        let _ = writeln!(file, "{line}");
    }
}

/// Whether this walk starts as macOS starts an app at login.
pub fn opened_at_login() -> bool {
    std::env::var_os("WALK_AT_LOGIN").is_some()
}

/// Whether the hand's control stands on the person's screen, with its keys.
pub fn shows_the_control() -> bool {
    std::env::var_os("WALK_SHOWS_CONTROL").is_some()
}

/// Stands for macOS's list of what opens at login, which belongs to the person: `on`, `refused` or no file.
pub fn login_item() -> String {
    std::fs::read_to_string(format!("{}/login-item", *DIR)).unwrap_or_default()
}

pub fn turn_login_item(is_on: bool) -> Result<(), String> {
    note(&format!("login item: {}", if is_on { "on" } else { "off" }));
    std::fs::write(format!("{}/login-item", *DIR), if is_on { "on" } else { "" }).map_err(|error| error.to_string())
}

/// Writes down how the menu bar item would look, and what its panel would hold.
pub fn menu_bar(looks: &str) {
    let _ = std::fs::write(format!("{}/menu-bar", *DIR), looks);
}

/// Stands in for the Trash: moves the file to `trash` in the walk's folder, under a name nothing has
/// there. A refusal leaves the file where it is, as the system's does.
pub fn to_trash(file: &std::path::Path) -> Result<PathBuf, String> {
    let trash = PathBuf::from(format!("{}/trash", *DIR));
    std::fs::create_dir_all(&trash).map_err(|error| error.to_string())?;
    let name = file.file_name().ok_or("it has no name")?.to_string_lossy().into_owned();
    let mut place = trash.join(&name);
    for number in 2.. {
        if place.symlink_metadata().is_err() {
            break;
        }
        place = trash.join(format!("{number} {name}"));
    }
    std::fs::rename(file, &place).map_err(|error| error.to_string())?;
    note(&format!("trash {} -> {}", file.display(), place.display()));
    Ok(place)
}

/// The path the walk answers a file panel with; no answer is a cancel.
pub fn picked(panel: &str) -> Option<PathBuf> {
    picked_many(panel)?.into_iter().next()
}

pub fn picked_many(panel: &str) -> Option<Vec<PathBuf>> {
    let answer = std::fs::read_to_string(format!("{}/pick", *DIR)).unwrap_or_default();
    note(&format!("panel {panel} -> {answer:?}"));
    let paths: Vec<PathBuf> =
        answer.lines().map(str::trim).filter(|line| !line.is_empty()).map(PathBuf::from).collect();
    (!paths.is_empty()).then_some(paths)
}

/// `NSEventType` values this driver sends.
const LEFT_DOWN: usize = 1;
const LEFT_UP: usize = 2;
const RIGHT_DOWN: usize = 3;
const RIGHT_UP: usize = 4;
const MOVED: usize = 5;
const DRAGGED: usize = 6;
const COMMAND: usize = 1 << 20;

unsafe fn mouse(view: &AnyObject, kind: usize, x: f64, y: f64, clicks: isize) {
    unsafe {
        let window: *mut AnyObject = msg_send![view, window];
        let number: isize = msg_send![&*window, windowNumber];
        let bounds: NSRect = msg_send![view, bounds];
        let flipped: Bool = msg_send![view, isFlipped];
        let local = NSPoint::new(x, if flipped.as_bool() { y } else { bounds.size.height - y });
        let nil: *const AnyObject = std::ptr::null();
        let at: NSPoint = msg_send![view, convertPoint: local, toView: nil];
        let info: *mut AnyObject = msg_send![class!(NSProcessInfo), processInfo];
        let time: f64 = msg_send![&*info, systemUptime];
        let pressure: f32 = if kind == LEFT_UP || kind == MOVED { 0.0 } else { 1.0 };
        let event: *mut AnyObject = msg_send![class!(NSEvent), mouseEventWithType: kind, location: at, modifierFlags: 0usize, timestamp: time, windowNumber: number, context: nil, eventNumber: 0isize, clickCount: clicks, pressure: pressure];
        match kind {
            LEFT_DOWN => { let _: () = msg_send![view, mouseDown: &*event]; }
            LEFT_UP => { let _: () = msg_send![view, mouseUp: &*event]; }
            RIGHT_DOWN => { let _: () = msg_send![view, rightMouseDown: &*event]; }
            RIGHT_UP => { let _: () = msg_send![view, rightMouseUp: &*event]; }
            DRAGGED => { let _: () = msg_send![view, mouseDragged: &*event]; }
            _ => { let _: () = msg_send![view, mouseMoved: &*event]; }
        }
    }
}

/// Beside the modifiers of `key`: the view is asked for a key equivalent also without ⌘, as AppKit asks for Ctrl.
const ASKS_FIRST: usize = 1;

unsafe fn key(view: &AnyObject, chars: &str, code: u16, flags: usize) {
    let asks_first = flags & (COMMAND | ASKS_FIRST) != 0;
    let flags = flags & !ASKS_FIRST;
    unsafe {
        let window: *mut AnyObject = msg_send![view, window];
        let number: isize = msg_send![&*window, windowNumber];
        let nil: *const AnyObject = std::ptr::null();
        let info: *mut AnyObject = msg_send![class!(NSProcessInfo), processInfo];
        let time: f64 = msg_send![&*info, systemUptime];
        let text = NSString::from_str(chars);
        for (kind, down) in [(10usize, true), (11usize, false)] {
            let event: *mut AnyObject = msg_send![class!(NSEvent), keyEventWithType: kind, location: NSPoint::new(0.0, 0.0), modifierFlags: flags, timestamp: time, windowNumber: number, context: nil, characters: &*text, charactersIgnoringModifiers: &*text, isARepeat: Bool::NO, keyCode: code];
            if !down {
                let _: () = msg_send![view, keyUp: &*event];
                continue;
            }
            if asks_first {
                let handled: Bool = msg_send![view, performKeyEquivalent: &*event];
                if handled.as_bool() {
                    continue;
                }
            }
            let _: () = msg_send![view, keyDown: &*event];
        }
    }
}

/// `NSWindow` levels: one well below the desktop picture's own (…626 on macOS 27), and the one `alwaysOnTop` gives.
const UNDER_THE_DESKTOP: isize = -2_147_483_640;
const ABOVE_THE_OTHERS: isize = 3;

/// Puts the walk's own window in front, under the desktop picture, or in the Dock, and says what macOS
/// and WebKit now make of it. Shown, the page counts as seen whatever lies over it, as in every walk.
unsafe fn place(view: &AnyObject, state: &str) -> String {
    unsafe {
        let window: *mut AnyObject = msg_send![view, window];
        let nil: *const AnyObject = std::ptr::null();
        let is_shown = state == "shown";
        let _: () = msg_send![view, _setWindowOcclusionDetectionEnabled: Bool::new(!is_shown)];
        if state == "minimised" {
            let _: () = msg_send![&*window, miniaturize: nil];
        } else {
            let _: () = msg_send![&*window, deminiaturize: nil];
        }
        // Under the desktop picture a window is covered for macOS and for WebKit, and no person sees it. A
        // transparent window counts as seen even there, so it is opaque only while it lies underneath.
        if state == "covered" {
            let _: () = msg_send![&*window, setLevel: UNDER_THE_DESKTOP];
            let _: () = msg_send![&*window, setAlphaValue: 1.0f64];
            let _: () = msg_send![&*window, orderBack: nil];
        } else {
            let _: () = msg_send![&*window, setAlphaValue: 0.0f64];
            let _: () = msg_send![&*window, setLevel: ABOVE_THE_OTHERS];
        }
        if is_shown {
            let _: () = msg_send![&*window, orderFrontRegardless];
        }
        let occlusion: usize = msg_send![&*window, occlusionState];
        let is_minimised: Bool = msg_send![&*window, isMiniaturized];
        format!("{{\"state\":\"{state}\",\"seenByMacos\":{},\"minimised\":{}}}", occlusion & 2 != 0, is_minimised.as_bool())
    }
}

/// Writes the page as WebKit draws it, so no screen is captured.
unsafe fn shot(view: &AnyObject, path: String, done: impl FnOnce(String) + Send + 'static) {
    let done = Mutex::new(Some(done));
    let block = block2::RcBlock::new(move |image: *mut AnyObject, _error: *mut AnyObject| {
        let written = !image.is_null()
            && unsafe {
                let data: *mut AnyObject = msg_send![&*image, TIFFRepresentation];
                !data.is_null() && {
                    let target = NSString::from_str(&path);
                    let ok: Bool = msg_send![&*data, writeToFile: &*target, atomically: Bool::YES];
                    ok.as_bool()
                }
            };
        if let Some(done) = done.lock().unwrap().take() {
            done(written.to_string());
        }
    });
    let nil: *const AnyObject = std::ptr::null();
    unsafe {
        let _: () = msg_send![view, takeSnapshotWithConfiguration: nil, completionHandler: &*block];
    }
}

/// The browser tab on show: the seat its page stands in, and the page.
unsafe fn web_page(view: &AnyObject) -> Option<(*mut AnyObject, *mut AnyObject)> {
    unsafe {
        let window: *mut AnyObject = msg_send![view, window];
        let content: *mut AnyObject = msg_send![&*window, contentView];
        let views: *mut AnyObject = msg_send![&*content, subviews];
        let count: usize = msg_send![&*views, count];
        (0..count).find_map(|index| {
            let seat: *mut AnyObject = msg_send![&*views, objectAtIndex: index];
            let is_hidden: Bool = msg_send![&*seat, isHidden];
            if (*seat).class().name().to_str() != Ok("AtlasWebSeat") || is_hidden.as_bool() {
                return None;
            }
            let inside: *mut AnyObject = msg_send![&*seat, subviews];
            let page: *mut AnyObject = msg_send![&*inside, firstObject];
            (!page.is_null()).then_some((seat, page))
        })
    }
}

/// Runs `js` in that page, which has no bridge to answer through.
unsafe fn web_eval(page: &AnyObject, js: &str, done: impl FnOnce(String) + Send + 'static) {
    let done = Mutex::new(Some(done));
    let block = block2::RcBlock::new(move |value: *mut AnyObject, _error: *mut AnyObject| {
        let said = if value.is_null() {
            "null".to_string()
        } else {
            let text: *mut AnyObject = unsafe { msg_send![&*value, description] };
            unsafe { &*text.cast::<NSString>() }.to_string()
        };
        if let Some(done) = done.lock().unwrap().take() {
            done(serde_json::to_string(&said).unwrap_or_default());
        }
    });
    let js = NSString::from_str(js);
    unsafe {
        let _: () = msg_send![page, evaluateJavaScript: &*js, completionHandler: &*block];
    }
}

/// What a press at `x`, `y` of the window would reach: the class of the view, and whether it is the page's.
unsafe fn hit(view: &AnyObject, seat: Option<*mut AnyObject>, x: f64, y: f64) -> (*mut AnyObject, bool) {
    unsafe {
        let window: *mut AnyObject = msg_send![view, window];
        let content: *mut AnyObject = msg_send![&*window, contentView];
        let bounds: NSRect = msg_send![&*content, bounds];
        let flipped: Bool = msg_send![&*content, isFlipped];
        let at = NSPoint::new(x, if flipped.as_bool() { y } else { bounds.size.height - y });
        let found: *mut AnyObject = msg_send![&*content, hitTest: at];
        let is_page = !found.is_null()
            && seat.is_some_and(|seat| {
                let inside: Bool = msg_send![&*found, isDescendantOf: &*seat];
                inside.as_bool()
            });
        (found, is_page)
    }
}

/// Reads one act at a time until the app ends.
pub fn start(app: &tauri::AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let mut asked_at = Instant::now();
        loop {
            // Between walks the driver looks seldom: a quiet while is measured in this same process.
            let is_walking = asked_at.elapsed() < Duration::from_secs(2);
            std::thread::sleep(Duration::from_millis(if is_walking { 15 } else { 500 }));
            let asked = format!("{}/cmd.json", *DIR);
            let Ok(text) = std::fs::read_to_string(&asked) else { continue };
            asked_at = Instant::now();
            let _ = std::fs::remove_file(&asked);
            if let Ok(act) = serde_json::from_str::<serde_json::Value>(&text) {
                answer(&app, act);
            }
        }
    });
}

fn answer(app: &tauri::AppHandle, act: serde_json::Value) {
    let out = format!("{}/out-{}.json", *DIR, act["id"].as_str().unwrap_or("0"));
    let done = move |body: String| {
        let part = format!("{out}.part");
        let _ = std::fs::write(&part, body);
        let _ = std::fs::rename(&part, &out);
    };
    let text = |name: &str| act[name].as_str().unwrap_or_default().to_string();
    let number = |name: &str| act[name].as_f64().unwrap_or_default();
    let op = text("op");
    // The menu bar is there without a window too.
    if op == "panel" {
        let (stands_in, act) = (app.clone(), text("chars"));
        let into = format!("{}/panel", *DIR);
        let _ = app.run_on_main_thread(move || {
            crate::app_shell::tray::panel::walk_panel::walks(&stands_in, &act, &into);
            done("1".into());
        });
        return;
    }
    let Some(window) = app.get_webview_window(crate::MAIN_WINDOW_LABEL) else {
        return done("\"no window\"".into());
    };
    if op == "close" {
        // As its red button does, so the app is asked first.
        let _ = window.close();
        return done("1".into());
    }
    if op == "eval" {
        let _ = window.eval_with_callback(text("js"), done);
        return;
    }
    if op == "size" {
        let _ = window.set_size(tauri::LogicalSize::new(number("x"), number("y")));
        return done("1".into());
    }
    let (x, y) = (number("x"), number("y"));
    let (kind, clicks) = (number("kind") as usize, number("clicks").max(1.0) as isize);
    let (chars, code, flags) = (text("chars"), number("code") as u16, number("flags") as usize);
    let path = text("path");
    let _ = window.with_webview(move |webview| unsafe {
        let view = &*webview.inner().cast::<AnyObject>();
        match op.as_str() {
            "mouse" => mouse(view, kind, x, y, clicks),
            "key" => key(view, &chars, code, flags),
            "text" => {
                let typed = NSString::from_str(&chars);
                let at = NSRange { location: isize::MAX as usize, length: 0 };
                let _: () = msg_send![view, insertText: &*typed, replacementRange: at];
            }
            "shot" => return shot(view, path, done),
            "web" => {
                let tab = web_page(view);
                let Some((seat, page)) = tab else {
                    return done("\"no page is shown\"".into());
                };
                match chars.as_str() {
                    "js" => return web_eval(&*page, &path, done),
                    "shot" => return shot(&*page, path, done),
                    // As AppKit asks: the views before the menu, then the one with the keyboard.
                    "key" if flags == 0 => key(&*page, &path, code, flags),
                    "key" => key(&*seat, &path, code, flags | ASKS_FIRST),
                    "text" => {
                        let typed = NSString::from_str(&path);
                        let at = NSRange { location: isize::MAX as usize, length: 0 };
                        let _: () = msg_send![&*page, insertText: &*typed, replacementRange: at];
                    }
                    "focus" => {
                        let window: *mut AnyObject = msg_send![view, window];
                        let _: Bool = msg_send![&*window, makeFirstResponder: &*page];
                        let first: *mut AnyObject = msg_send![&*window, firstResponder];
                        let is_view: Bool = msg_send![&*first, isKindOfClass: class!(NSView)];
                        let keeps = is_view.as_bool() && { let inside: Bool = msg_send![&*first, isDescendantOf: &*seat]; inside.as_bool() };
                        return done(keeps.to_string());
                    }
                    _ => {
                        let window: *mut AnyObject = msg_send![view, window];
                        let (found, is_page) = hit(view, Some(seat), x, y);
                        let class = if found.is_null() { "nothing".into() } else { (*found).class().name().to_string_lossy().into_owned() };
                        let first: *mut AnyObject = msg_send![&*window, firstResponder];
                        let typing: Bool = msg_send![&*first, isKindOfClass: class!(NSView)];
                        let has_keys = typing.as_bool() && {
                            let inside: Bool = msg_send![&*first, isDescendantOf: &*seat];
                            inside.as_bool()
                        };
                        let frame: NSRect = msg_send![&*seat, frame];
                        let program: i32 = msg_send![&*page, _webProcessIdentifier];
                        return done(format!("{{\"hits\":\"{class}\",\"isPage\":{is_page},\"pageHasKeys\":{has_keys},\"program\":{program},\"seat\":[{},{},{},{}]}}", frame.origin.x, frame.origin.y, frame.size.width, frame.size.height));
                    }
                }
            }
            "place" => return done(place(view, &chars)),
            "pids" => {
                let page: i32 = msg_send![view, _webProcessIdentifier];
                return done(format!("{{\"app\":{},\"page\":{page}}}", std::process::id()));
            }
            _ => return done("\"unknown op\"".into()),
        }
        done("1".into());
    });
}
