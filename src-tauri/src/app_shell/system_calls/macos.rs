//! macOS calls with no safe wrapper in a crate this app links: the Objective-C pieces the typed `objc2`
//! crates do not cover. Every function here is safe to call; the `unsafe` stays inside it.
//! What reads a process is `machine-calls`.

pub(crate) mod login_item;
pub(crate) mod panel;
pub(crate) mod title_bar;
pub(crate) mod typed_text;
pub(crate) mod unseen_window;
pub(crate) mod web_seat;
pub(crate) mod webview;
pub(crate) mod window_list;
