//! Control, Command and the full stop turn the hand off from any app, and on again. macOS is asked for that
//! one combination while the control is on the screen and for none otherwise.

use tauri::{AppHandle, Manager as _, Runtime};
use tauri_plugin_global_shortcut::{
    Builder, Code, Error, GlobalShortcut, GlobalShortcutExt as _, Modifiers, Shortcut,
    ShortcutState,
};

fn turns_it() -> Shortcut {
    Shortcut::new(Some(Modifiers::CONTROL | Modifiers::SUPER), Code::Period)
}

/// `false` where macOS does not give them, as when another app has them for itself: the control works
/// without. On the main thread.
pub(super) fn are_heard<R: Runtime>(app: &AppHandle<R>, turns: fn()) -> bool {
    let heard = is_there(app).and_then(|()| {
        app.global_shortcut()
            .on_shortcut(turns_it(), move |_, _, event| {
                if event.state == ShortcutState::Pressed {
                    turns();
                }
            })
    });
    heard
        .inspect_err(|error| log::warn!("the keys of the hand's control are not heard: {error}"))
        .is_ok()
}

fn is_there<R: Runtime>(app: &AppHandle<R>) -> Result<(), Error> {
    if app.try_state::<GlobalShortcut<R>>().is_none() {
        app.plugin(Builder::new().build())?;
    }
    Ok(())
}

pub(super) fn are_heard_no_more<R: Runtime>(app: &AppHandle<R>) {
    let Some(keys) = app.try_state::<GlobalShortcut<R>>() else {
        return;
    };
    if let Err(error) = keys.unregister(turns_it()) {
        log::warn!("the keys of the hand's control are still heard: {error}");
    }
}
