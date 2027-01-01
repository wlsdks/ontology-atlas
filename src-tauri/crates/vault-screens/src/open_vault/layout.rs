//! The map's requests: the WebView names the folder this app holds for it, its open and revision,
//! and the reply is the bytes of the model it draws or of a view's layout (`map_model::wire`, the
//! first byte naming which). The graph is read here, from the held folder; only while a folder is
//! still being read does the request carry what the page has of it. A layout is numbered per window
//! and view, and a newer number outdates every older one of both (`OpenVaults::begin_layout`); a
//! model and an open branch are never outdated, for no newer one replaces them.
//!
//! The folder's queue only hands its rows over. The job runs on the layout pool, beside that queue,
//! so a save waits for no layout; the Flat map and Neural start as many scoped threads as
//! [`threads_for`] gives, so each holds one pool thread plus that many workers, and the others one.
//! It stops at the next check once it is outdated or [`LAYOUT_DEADLINE`] after the request arrived,
//! and answers `cancelled`. Only a Flat layout that panics or gives a number that is not finite is
//! answered with the seeded placement; anything else answers `layout-failed`.

use std::sync::Arc;
use std::time::{Duration, Instant};

use folder_answers::tree_facts::ReaderLanguage;
use map_layout::wire::{View, WireError};
use map_model::MapRows;
use map_model::wire::{GraphSource, answer, graph_source};
use open_folder::{ConceptRow, RelationRow};
use serde::Deserialize;
use serde::de::IntoDeserializer;
use serde::de::value::Error as NoSuchLanguage;
use tauri::ipc::{InvokeBody, Request, Response};

use super::OpenVaults;
use super::pool::{Pool, run_on};
use super::protocol::{OpenVaultError, OpenVaultIdentity, RequestKind};
use super::requests::Cancellation;
use super::session::HeldFolders;

/// One cap for the app and the site's layout program; the worst body and its peak are measured
/// beside it in `map_layout::wire`.
pub(crate) use map_layout::wire::LAYOUT_REQUEST_BYTES_MAX;

/// How long a layout may run, counted from its request's arrival. The WebView stops waiting after
/// the same 10 s and keeps the picture it has, so a longer job would only hold the pool.
pub(crate) const LAYOUT_DEADLINE: Duration = Duration::from_secs(10);

/// The most threads a layout takes while its folder is still being read. A faster one is drawn before
/// the rest of the folder replaces it, so a large map would appear, and drop frames, twice.
const THREADS_WHILE_READING: usize = 6;

/// Bytes 0 to 4 of a request: the view and the request number.
const REQUEST_HEAD: usize = 5;

/// The byte of a reply that holds its outcome (`map_layout::wire`: view, number, outcome).
const REPLY_OUTCOME_AT: usize = 5;
const OUTCOME_SEEDED: u8 = 1;

/// What a view's layouts are numbered as. `None` for the model and for what no Flat layout draws:
/// the map of one world and the branch of another are asked for beside each other, and both drawn.
const fn kind_of(view: View) -> Option<RequestKind> {
    match view {
        View::Flat => Some(RequestKind::Layout),
        View::Hex => Some(RequestKind::HexLayout),
        View::Neural => Some(RequestKind::NeuralLayout),
        View::Model | View::Branch => None,
    }
}

/// What a body is numbered as and the number it claims, read before any decoding: a body over
/// [`LAYOUT_REQUEST_BYTES_MAX`], of a view this app does not know or too short to carry a number is
/// refused as `layout-malformed`. O(1).
pub(crate) fn request_head(body: &[u8]) -> Result<(Option<RequestKind>, u32), OpenVaultError> {
    if body.len() > LAYOUT_REQUEST_BYTES_MAX {
        return Err(OpenVaultError::LayoutMalformed);
    }
    let Some(&[view, a, b, c, d]) = body.get(..REQUEST_HEAD) else {
        return Err(OpenVaultError::LayoutMalformed);
    };
    let view = View::of(view).ok_or(OpenVaultError::LayoutMalformed)?;
    Ok((kind_of(view), u32::from_le_bytes([a, b, c, d])))
}

/// The folder a request asks about, as its window held it at the revision asked: its rows, shared
/// with the folder, and the language that names them.
pub(crate) struct HeldMap {
    concepts: Vec<Arc<ConceptRow>>,
    relations: Vec<Arc<RelationRow>>,
    language: ReaderLanguage,
}

impl HeldMap {
    fn rows(&self) -> MapRows {
        MapRows::held(&self.concepts, &self.relations, |concept| {
            self.language.concept_name(concept)
        })
    }
}

/// The folder `body` asks about, read in its queue's turn; `None` for a request that carries its
/// graph. Refused as `stale-revision` or `stale-open` where the folder moved past what was asked:
/// the page then asks again about the folder it has by then. O(rows) clones of shared rows.
async fn held_map(
    folders: &HeldFolders,
    window: &str,
    body: &[u8],
) -> Result<Option<HeldMap>, OpenVaultError> {
    let GraphSource::Held(held) = graph_source(body).map_err(code_of)? else {
        return Ok(None);
    };
    let language = IntoDeserializer::<NoSuchLanguage>::into_deserializer(held.language);
    let language =
        ReaderLanguage::deserialize(language).map_err(|_| OpenVaultError::LayoutMalformed)?;
    let at = OpenVaultIdentity {
        open_id: held.open_id,
        revision: held.revision,
    };
    folders
        .ask(window, at, move |folder| {
            Ok(Some(HeldMap {
                concepts: folder.concepts().to_vec(),
                relations: folder.relations().to_vec(),
                language,
            }))
        })
        .await
}

/// The threads a layout runs on, of the pool's: all of them over the whole folder, which the app
/// holds; a request that carries its graph is of a folder still being read.
fn threads_for(held: Option<&HeldMap>, pool_threads: usize) -> usize {
    match held {
        Some(_) => pool_threads,
        None => pool_threads.min(THREADS_WHILE_READING),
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

#[expect(
    clippy::needless_pass_by_value,
    reason = "passed to `map` or `map_err` as a function, which hands over its argument"
)]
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
pub(crate) async fn lay_out<S>(
    body: Vec<u8>,
    held: Option<HeldMap>,
    stop: S,
) -> Result<Vec<u8>, OpenVaultError>
where
    S: Fn() -> bool + Send + Sync + 'static,
{
    let threads = threads_for(held.as_ref(), Pool::Layout.threads());
    run_on(Pool::Layout, move || {
        if stop() {
            return Err(OpenVaultError::Cancelled);
        }
        let rows = held.as_ref().map(HeldMap::rows);
        let reply = answer(&body, rows, threads, &stop).map_err(code_of)?;
        if reply.get(REPLY_OUTCOME_AT) == Some(&OUTCOME_SEEDED) {
            log::warn!("open-vault layout failed and was answered with the seeded placement");
        }
        Ok(reply)
    })
    .await
}

/// The command without Tauri: numbers a layout for `window` before it waits on the folder, then
/// answers until a newer layout of the window for the same view, a reload, or [`LAYOUT_DEADLINE`]
/// after `arrived`.
pub(crate) async fn answer_layout(
    state: &OpenVaults,
    folders: &HeldFolders,
    window: &str,
    body: &[u8],
    arrived: Instant,
) -> Result<Vec<u8>, OpenVaultError> {
    let deadline = arrived + LAYOUT_DEADLINE;
    if let (Some(kind), number) = request_head(body)? {
        let cancellation = state.begin_layout(window, kind, number)?;
        let held = held_map(folders, window, body).await?;
        lay_out(body.to_vec(), held, stop_when(cancellation, deadline)).await
    } else {
        let held = held_map(folders, window, body).await?;
        lay_out(body.to_vec(), held, move || Instant::now() >= deadline).await
    }
}

/// Answers the map request the body holds with the reply bytes. Fails with a code:
/// `layout-malformed`, `stale-open` or `stale-revision` (the folder asked about is not the one held),
/// `cancelled` (a newer layout of this window for the same view, a reload, or the deadline) or
/// `layout-failed`.
#[tauri::command]
pub async fn open_vault_layout<R: tauri::Runtime>(
    webview: tauri::Webview<R>,
    state: tauri::State<'_, OpenVaults>,
    folders: tauri::State<'_, HeldFolders>,
    request: Request<'_>,
) -> Result<Response, String> {
    let arrived = Instant::now();
    let InvokeBody::Raw(body) = request.body() else {
        return Err(OpenVaultError::LayoutMalformed.into());
    };
    Ok(Response::new(
        answer_layout(&state, &folders, webview.label(), body, arrived).await?,
    ))
}

/// Whether a panic's message is kept out of the logs: one on a layout pool thread, or one raised
/// in the map crates' code on a cluster worker. Its message can quote a concept id of the open
/// folder (a failed `expect`, a string slice), and the panic log would keep it on disk.
pub fn withholds_message(thread: Option<&str>, file: Option<&str>) -> bool {
    thread.is_some_and(|name| name.starts_with(Pool::Layout.thread_name()))
        || file.is_some_and(|file| {
            let file = file.replace('\\', "/");
            file.contains("map-layout/src/") || file.contains("map-model/src/")
        })
}

#[cfg(test)]
#[path = "layout_tests.rs"]
mod tests;
