//! How many row parts an open sent that its page has not taken yet. A part waits while
//! [`PARTS_IN_FLIGHT`] are out, so the serialized parts waiting in the WebView's channel stay
//! bounded instead of a whole folder queuing at once.
#![expect(
    clippy::needless_pass_by_value,
    reason = "Tauri commands take owned arguments"
)]

use std::collections::HashMap;
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};
use std::time::{Duration, Instant};

/// Parts sent and not yet taken: the next is ready the moment the page takes one.
pub(super) const PARTS_IN_FLIGHT: u32 = 2;
/// A page that takes no part for this long does not acknowledge them; the open stops waiting.
const PAGE_SILENT_AFTER: Duration = Duration::from_secs(2);
/// How often a wait looks whether the open was let go.
const CANCEL_CHECK: Duration = Duration::from_millis(50);

#[derive(Default)]
pub(super) struct PartsInFlight {
    state: Mutex<Flight>,
    taken: Condvar,
}

#[derive(Default)]
struct Flight {
    out: u32,
    /// The page took nothing within [`PAGE_SILENT_AFTER`]: parts go without waiting from then on.
    unacknowledged: bool,
}

impl PartsInFlight {
    /// Waits until fewer than [`PARTS_IN_FLIGHT`] parts are out, then counts one more. Returns at
    /// once when `is_cancelled` says the open was let go, and stops waiting for good when the page
    /// takes nothing for [`PAGE_SILENT_AFTER`].
    pub(super) fn before_send(&self, is_cancelled: &dyn Fn() -> bool) {
        let started = Instant::now();
        let mut flight = self.locked();
        while flight.out >= PARTS_IN_FLIGHT && !flight.unacknowledged && !is_cancelled() {
            if started.elapsed() >= PAGE_SILENT_AFTER {
                log::warn!("the page took no rows for a while; the open sends the rest unpaced");
                flight.unacknowledged = true;
                break;
            }
            flight = self
                .taken
                .wait_timeout(flight, CANCEL_CHECK)
                .unwrap_or_else(PoisonError::into_inner)
                .0;
        }
        flight.out += 1;
    }

    /// The page took a part.
    pub(super) fn taken(&self) {
        let mut flight = self.locked();
        flight.out = flight.out.saturating_sub(1);
        drop(flight);
        self.taken.notify_all();
    }

    fn locked(&self) -> MutexGuard<'_, Flight> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// Each window's open and the parts its page has yet to take.
#[derive(Default)]
pub(crate) struct PagesTaking(Mutex<HashMap<String, (u32, Arc<PartsInFlight>)>>);

impl PagesTaking {
    /// A new count for `open_id` in `window`, in place of an older open's.
    pub(super) fn start(&self, window: &str, open_id: u32) -> Arc<PartsInFlight> {
        let flight = Arc::new(PartsInFlight::default());
        let mut pages = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if pages.get(window).is_none_or(|(held, _)| *held <= open_id) {
            pages.insert(window.to_string(), (open_id, Arc::clone(&flight)));
        }
        flight
    }

    /// The page of `window` took a part of `open_id`; a part of an open let go counts nothing.
    pub(super) fn taken(&self, window: &str, open_id: u32) {
        let pages = self.0.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some((held, flight)) = pages.get(window)
            && *held == open_id
        {
            flight.taken();
        }
    }
}

/// The page took one row part of `open_id` (a `rows` or `changed` message), so the next may go.
#[tauri::command]
pub(crate) fn open_vault_part_taken(
    webview: tauri::Webview,
    pages: tauri::State<'_, PagesTaking>,
    open_id: u32,
) {
    pages.taken(webview.label(), open_id);
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;
    use std::sync::atomic::{AtomicBool, Ordering};
    use std::thread;

    use super::*;

    #[test]
    fn a_third_part_waits_until_the_page_takes_one() {
        let flight = Arc::new(PartsInFlight::default());
        flight.before_send(&|| false);
        flight.before_send(&|| false);
        let sent = Arc::new(AtomicBool::new(false));
        let sender = {
            let (flight, sent) = (Arc::clone(&flight), Arc::clone(&sent));
            thread::spawn(move || {
                flight.before_send(&|| false);
                sent.store(true, Ordering::SeqCst);
            })
        };
        thread::sleep(Duration::from_millis(200));
        assert!(!sent.load(Ordering::SeqCst), "two parts are out");
        flight.taken();
        sender.join().unwrap();
        assert!(sent.load(Ordering::SeqCst));
    }

    #[test]
    fn a_let_go_open_does_not_wait() {
        let flight = PartsInFlight::default();
        flight.before_send(&|| false);
        flight.before_send(&|| false);
        let started = Instant::now();
        flight.before_send(&|| true);
        assert!(started.elapsed() < PAGE_SILENT_AFTER);
    }

    #[test]
    fn a_page_that_never_acknowledges_is_waited_for_once() {
        let flight = PartsInFlight::default();
        flight.before_send(&|| false);
        flight.before_send(&|| false);
        let started = Instant::now();
        flight.before_send(&|| false);
        assert!(started.elapsed() >= PAGE_SILENT_AFTER);
        let again = Instant::now();
        for _ in 0..10 {
            flight.before_send(&|| false);
        }
        assert!(again.elapsed() < CANCEL_CHECK);
    }
}
