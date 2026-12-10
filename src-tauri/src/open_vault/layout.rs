//! The Flat map's layout: the WebView sends the model it is about to draw as the bytes
//! `map_layout::wire` reads, and the reply is the bytes it writes. The request carries its own
//! input, so a layout needs no open folder; it is numbered per window, and a newer number outdates
//! every older job of the window (`OpenVaults::begin_layout`).
//!
//! The job runs on the layout pool and lays clusters out on as many scoped threads as the pool
//! has, so a layout holds one pool thread plus that many workers. It stops at the next check once
//! it is outdated or [`LAYOUT_DEADLINE`] after the request arrived, and answers `cancelled`; only a
//! layout that panics or gives a number that is not finite is answered with the seeded placement.

use std::io::Write;
use std::panic::PanicHookInfo;
use std::time::{Duration, Instant};

use map_layout::wire::{answer, WireError, WIRE_VERSION};
use tauri::ipc::{InvokeBody, Request, Response};

use super::pool::{run_on, Pool};
use super::protocol::OpenVaultError;
use super::requests::Cancellation;
use super::OpenVaults;
use crate::app_shell::app_log::{append_panic_report_file, format_panic_report};

/// The largest request body read. The largest real request, the 20,000-file golden
/// (`synth-20000`: 11,000 concepts), is 437,813 bytes; 8 MiB leaves 19 times that for a larger
/// folder while bounding the ids one body can make the reader copy (16 bytes a body byte,
/// `map_layout::wire`) at 128 MiB.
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

/// Lays out the Flat map the request body describes and answers with the reply bytes. Fails with a
/// code: `layout-malformed`, `cancelled` (a newer request of this window, a reload, or the
/// deadline) or `layout-failed`.
#[tauri::command]
pub(crate) async fn open_vault_layout<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    request: Request<'_>,
) -> Result<Response, String> {
    let deadline = Instant::now() + LAYOUT_DEADLINE;
    let InvokeBody::Raw(body) = request.body() else {
        return Err(OpenVaultError::LayoutMalformed.into());
    };
    let number = request_number(body)?;
    let cancellation = state.begin_layout(webview.label(), number)?;
    let reply = lay_out(body.clone(), stop_when(cancellation, deadline)).await?;
    Ok(Response::new(reply))
}

/// Whether a panic's message is kept out of the logs: one on a layout pool thread, or one raised
/// in `map-layout`'s code on a cluster worker. Its message can quote a concept id of the open
/// folder (a failed `expect`, a string slice), and the panic log would keep it on disk.
fn withholds_message(thread: Option<&str>, file: Option<&str>) -> bool {
    thread.is_some_and(|name| name.starts_with(Pool::Layout.thread_name()))
        || file.is_some_and(|file| file.replace('\\', "/").contains("map-layout/src/"))
}

/// Where the line a withheld layout panic leaves is written.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum PanicSink {
    PanicLog,
    Stderr,
}

type PanicHook = Box<dyn Fn(&PanicHookInfo<'_>) + Send + Sync + 'static>;

/// A hook that writes a layout's panic as its thread, place and the words "layout panic" to
/// `write`, and passes every other panic to `previous` unchanged.
pub(crate) fn layout_panic_hook(
    previous: PanicHook,
    write: impl Fn(PanicSink, &str) + Send + Sync + 'static,
) -> PanicHook {
    Box::new(move |info: &PanicHookInfo<'_>| {
        let thread = std::thread::current();
        if !withholds_message(thread.name(), info.location().map(|at| at.file())) {
            previous(info);
            return;
        }
        let location = info
            .location()
            .map(|at| format!("{}:{}:{}", at.file(), at.line(), at.column()))
            .unwrap_or_else(|| "unknown location".to_string());
        let report = format_panic_report(
            thread.name().unwrap_or("unnamed"),
            &location,
            "layout panic",
        );
        write(PanicSink::PanicLog, &report);
        write(PanicSink::Stderr, &report);
    })
}

/// Puts [`layout_panic_hook`] over the app's panic logger: a layout's panic reaches `panic.log`
/// and standard error without its message. It is caught and answered with the seeded placement,
/// which the app log records (`lay_out`).
pub(crate) fn withhold_layout_panic_messages() {
    let previous = std::panic::take_hook();
    std::panic::set_hook(layout_panic_hook(previous, |sink, report| match sink {
        PanicSink::PanicLog => append_panic_report_file(report),
        // `writeln!`, not `eprintln!`, which panics on a closed pipe; a panic here would abort.
        PanicSink::Stderr => {
            let _ = writeln!(std::io::stderr(), "{report}");
        }
    }));
}

#[cfg(test)]
#[path = "layout_tests.rs"]
mod tests;
