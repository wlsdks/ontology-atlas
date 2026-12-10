//! The Flat map's layout: the WebView sends the model it is about to draw as the bytes
//! `map_layout::wire` reads, and the reply is the bytes it writes. The request carries its own
//! input, so a layout needs no open folder; it is numbered per window, and a newer number outdates
//! every older job of the window (`OpenVaults::begin_layout`).
//!
//! The job runs on the layout pool and lays clusters out on as many scoped threads as the pool
//! has, so a layout holds one pool thread plus that many workers. It stops at the next check once
//! it is outdated or [`LAYOUT_DEADLINE`] after the request arrived, and answers `cancelled`; only a
//! layout that panics or gives a number that is not finite is answered with the seeded placement.

use std::time::{Duration, Instant};

use map_layout::wire::{answer, WireError, WIRE_VERSION};
use tauri::ipc::{InvokeBody, Request, Response};

use super::pool::{run_on, Pool};
use super::protocol::OpenVaultError;
use super::requests::Cancellation;
use super::OpenVaults;

/// The largest request body read. The largest real request, the 20,000-file golden
/// (`synth-20000`: 11,000 concepts), is 437,813 bytes; 8 MiB leaves 19 times that for a larger
/// folder. The worst 8 MiB body, one id named as often as the reader's copy budget allows, peaks
/// at 160 MB while it is read (measured, ids of 1 to 104 bytes).
pub(crate) const LAYOUT_REQUEST_BYTES_MAX: usize = 8 * 1024 * 1024;

/// How long a layout may run, counted from its request's arrival. The WebView stops waiting after
/// the same 10 s and keeps the picture it has, so a longer job would only hold the pool.
pub(crate) const LAYOUT_DEADLINE: Duration = Duration::from_secs(10);

/// Bytes 0 to 4 of a request: the wire version and the request number.
const REQUEST_HEAD: usize = 5;

/// The byte of a reply that holds its outcome (`map_layout::wire`: version, number, outcome).
const REPLY_OUTCOME_AT: usize = 5;
const OUTCOME_SEEDED: u8 = 1;

/// The request number a body claims, read before any decoding: a body over
/// [`LAYOUT_REQUEST_BYTES_MAX`], of another wire version or too short to carry a number is refused
/// as `layout-malformed`. O(1).
pub(crate) fn request_number(body: &[u8]) -> Result<u32, OpenVaultError> {
    if body.len() > LAYOUT_REQUEST_BYTES_MAX {
        return Err(OpenVaultError::LayoutMalformed);
    }
    match body.get(..REQUEST_HEAD) {
        Some(&[version, a, b, c, d]) if version == WIRE_VERSION => {
            Ok(u32::from_le_bytes([a, b, c, d]))
        }
        _ => Err(OpenVaultError::LayoutMalformed),
    }
}

/// The question a layout asks between units of work: outdated, or past its deadline. Two atomic
/// loads and a clock read.
pub(crate) fn stop_when(
    cancellation: Cancellation,
    deadline: Instant,
) -> impl Fn() -> bool + Send + Sync + 'static {
    move || cancellation.is_cancelled() || Instant::now() >= deadline
}

fn code_of(error: WireError) -> OpenVaultError {
    match error {
        WireError::Malformed { .. } => {
            // The offset and the reason name no id (`WireError::Malformed`).
            log::warn!("open-vault layout request refused: {error}");
            OpenVaultError::LayoutMalformed
        }
        WireError::Stopped => OpenVaultError::Cancelled,
        WireError::Failed => OpenVaultError::LayoutFailed,
    }
}

/// Answers one request on the layout pool, asking `stop` before it starts and between units of
/// work. Rejects with `cancelled` once `stop` says yes, `layout-malformed` for bytes the wire
/// refuses and `layout-failed` when no finite picture came out.
pub(crate) async fn lay_out<S>(body: Vec<u8>, stop: S) -> Result<Vec<u8>, OpenVaultError>
where
    S: Fn() -> bool + Send + Sync + 'static,
{
    let threads = Pool::Layout.threads();
    run_on(Pool::Layout, move || {
        if stop() {
            return Err(OpenVaultError::Cancelled);
        }
        let reply = answer(&body, threads, &stop).map_err(code_of)?;
        if reply.get(REPLY_OUTCOME_AT) == Some(&OUTCOME_SEEDED) {
            log::warn!("open-vault layout failed and was answered with the seeded placement");
        }
        Ok(reply)
    })
    .await
}

/// The command without Tauri: numbers the request for `window`, then lays it out until a newer
/// request of the window, a reload, or [`LAYOUT_DEADLINE`] after `arrived`.
pub(crate) async fn answer_layout(
    state: &OpenVaults,
    window: &str,
    body: &[u8],
    arrived: Instant,
) -> Result<Vec<u8>, OpenVaultError> {
    let number = request_number(body)?;
    let cancellation = state.begin_layout(window, number)?;
    lay_out(
        body.to_vec(),
        stop_when(cancellation, arrived + LAYOUT_DEADLINE),
    )
    .await
}

/// Lays out the Flat map the request body describes and answers with the reply bytes. Fails with a
/// code: `layout-malformed`, `cancelled` (a newer request of this window, a reload, or the
/// deadline) or `layout-failed`.
#[tauri::command]
pub(crate) async fn open_vault_layout<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: Request<'_>,
) -> Result<Response, String> {
    let arrived = Instant::now();
    let InvokeBody::Raw(body) = request.body() else {
        return Err(OpenVaultError::LayoutMalformed.into());
    };
    Ok(Response::new(
        answer_layout(&state, webview.label(), body, arrived).await?,
    ))
}

/// Whether a panic's message is kept out of the logs: one on a layout pool thread, or one raised
/// in `map-layout`'s code on a cluster worker. Its message can quote a concept id of the open
/// folder (a failed `expect`, a string slice), and the panic log would keep it on disk.
pub(crate) fn withholds_message(thread: Option<&str>, file: Option<&str>) -> bool {
    thread.is_some_and(|name| name.starts_with(Pool::Layout.thread_name()))
        || file.is_some_and(|file| file.replace('\\', "/").contains("map-layout/src/"))
}

#[cfg(test)]
#[path = "layout_tests.rs"]
mod tests;
