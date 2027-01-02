//! An answer pressed in the panel, on its way to the agent. It goes on once the panel is closed, and one
//! that a later panel must know of is held here by its request's id.

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::time::Instant;

use tauri::AppHandle;

use super::panel;
use super::panel::Earlier;
use crate::app_shell::asks_of_tasks::{Answer, Became};
use crate::app_shell::control_tower;
use crate::app_shell::outside_window::sessions::Shown;

thread_local! {
    /// On the main thread.
    static EARLIER: RefCell<BTreeMap<String, Earlier>> = const { RefCell::new(BTreeMap::new()) };
}

pub(super) fn earlier(ask: &str) -> Option<Earlier> {
    EARLIER.with_borrow(|earlier| earlier.get(ask).copied())
}

/// Lets go of what is over: a request that waits no more is asked again under another id.
pub(super) fn only_of(shown: &Shown) {
    let tasks = shown.waits.iter().filter_map(|one| one.task.as_ref());
    let asks: Vec<&str> = tasks
        .flat_map(|task| task.asks.iter().map(|(id, _)| id.as_str()))
        .collect();
    EARLIER.with_borrow_mut(|earlier| {
        earlier
            .retain(|id, is| matches!(is, Earlier::UnderWay { .. }) || asks.contains(&id.as_str()));
    });
}

/// The panel says with it that the person pressed this answer.
pub(super) fn sends(app: &AppHandle, ask: String, terminal: String, answer: Answer) {
    let since = Instant::now();
    let is_second = EARLIER.with_borrow_mut(|earlier| {
        let is_second = earlier.contains_key(&ask);
        earlier
            .entry(ask.clone())
            .or_insert(Earlier::UnderWay { answer, since });
        is_second
    });
    if is_second {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move {
        let sent = (control_tower::asks(&app).answers_for_the_person)(ask.clone(), answer);
        let became = sent.await;
        if became == Became::Sent {
            control_tower::was_answered(&app, terminal);
        }
        // It fails only once the event loop has ended, and the panel with it.
        let _ = app.run_on_main_thread(move || {
            EARLIER.with_borrow_mut(|earlier| {
                if became == Became::CannotTell {
                    earlier.insert(ask.clone(), Earlier::InDoubt);
                } else {
                    earlier.remove(&ask);
                }
            });
            panel::became(&ask, became);
        });
    });
}
