use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use map_layout::wire::{Outcome, Request, View, decode_reply, decode_request, encode_request};

use super::{
    LAYOUT_DEADLINE, LAYOUT_REQUEST_BYTES_MAX, answer_layout, lay_out, request_head, stop_when,
    withholds_message,
};
use crate::open_vault::OpenVaults;
use crate::open_vault::pool::{Pool, run_on};
use crate::open_vault::protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use crate::open_vault::search::{SearchRequest, search_snapshot};
use crate::open_vault::snapshot::{GraphSnapshot, NodeKind, SnapshotMessage};

/// The goldens `map-layout` keeps, with the digests of their positions' bits stored beside them,
/// so this lane holds the bytes the crate's own lane holds.
#[path = "../../crates/map-layout/tests/golden_input/mod.rs"]
mod golden_input;

fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
    tauri::async_runtime::block_on(future)
}

fn request_bytes(name: &'static str, number: u32) -> Vec<u8> {
    let case = golden_input::read_case(name);
    encode_request(&Request {
        number,
        tokens: case.tokens,
        frame: case.frame,
        model: case.model,
        order: case.order,
        pins: case.pins,
    })
}

fn never() -> bool {
    false
}

/// A stop that tells `started` it was asked, then holds the job until `release` sends.
fn held(
    started: Sender<()>,
    release: Receiver<()>,
    then: impl Fn() -> bool + Send + Sync + 'static,
) -> impl Fn() -> bool + Send + Sync + 'static {
    let started = Mutex::new(Some(started));
    let release = Mutex::new(release);
    move || {
        if let Some(started) = started.lock().unwrap().take() {
            let _ = started.send(());
            let _ = release.lock().unwrap().recv();
        }
        then()
    }
}

/// FNV-1a over the bits of every position in placement order, as the goldens' digests are.
fn digest_f32(positions: &[(String, f32, f32)]) -> u64 {
    positions
        .iter()
        .flat_map(|&(_, x, y)| [u64::from(x.to_bits()), u64::from(y.to_bits())])
        .fold(0xcbf2_9ce4_8422_2325_u64, |h, b| {
            (h ^ b).wrapping_mul(0x100_0000_01b3)
        })
}

#[test]
fn a_body_too_large_of_another_version_or_too_short_is_refused_before_decoding() {
    let mut body = vec![map_layout::wire::WIRE_VERSION, 7, 1, 0, 0];
    assert_eq!(request_head(&body), Ok((RequestKind::Layout, 263)));
    body.resize(LAYOUT_REQUEST_BYTES_MAX, 0);
    assert_eq!(request_head(&body), Ok((RequestKind::Layout, 263)));
    body.push(0);
    assert_eq!(request_head(&body), Err(OpenVaultError::LayoutMalformed));
    assert_eq!(
        request_head(&[4, 7, 0, 0, 0]),
        Err(OpenVaultError::LayoutMalformed)
    );
    assert_eq!(
        request_head(&[1, 7, 0, 0]),
        Err(OpenVaultError::LayoutMalformed)
    );
}

/// The cap leaves room for a folder much larger than the largest real request.
#[test]
fn the_largest_golden_request_fits_the_cap_many_times_over() {
    let largest = request_bytes("synth-20000", 1).len();
    assert!(
        largest * 16 < LAYOUT_REQUEST_BYTES_MAX,
        "{largest} bytes against a cap of {LAYOUT_REQUEST_BYTES_MAX}"
    );
}

#[test]
fn malformed_bytes_reject_layout_malformed() {
    let mut body = request_bytes("one-empty-domain", 1);
    body.truncate(body.len() / 2);
    assert_eq!(
        block_on(lay_out(body, never)),
        Err(OpenVaultError::LayoutMalformed)
    );
    assert_eq!(
        block_on(lay_out(vec![1, 1, 0, 0, 0], never)),
        Err(OpenVaultError::LayoutMalformed)
    );
}

/// Stored beside the golden by `map-layout`'s own test on Linux; this one runs on macOS and
/// Windows, so the three hold the same bytes, and through the pool's own thread count.
#[test]
fn the_synth_2000_golden_answers_with_the_digest_stored_beside_it() {
    let case = golden_input::read_case("synth-2000");
    // The golden's one number a parser without `float_roundtrip` reads 1 ULP low, as 44.8.
    let compact = case
        .frame
        .as_ref()
        .and_then(|frame| frame.compact_titles.as_ref());
    assert_eq!(
        compact.map(|titles| titles["domain:dom-0"].half_width_px.to_bits()),
        Some(44.800000000000004_f64.to_bits())
    );
    let body = request_bytes("synth-2000", 3);
    let (_, ids) = decode_request(&body).unwrap();
    let reply = decode_reply(&block_on(lay_out(body, never)).unwrap(), &ids).unwrap();
    assert_eq!(reply.number, 3);
    assert_eq!(reply.outcome, Outcome::Settled);
    let placed: Vec<&str> = reply.positions.iter().map(|(id, ..)| id.as_str()).collect();
    let expected: Vec<&str> = case.expected.ids.iter().map(String::as_str).collect();
    assert_eq!(placed, expected);
    assert_eq!(digest_f32(&reply.positions), case.digest_f32);
}

#[test]
fn a_job_runs_on_a_layout_pool_thread() {
    let name = Arc::new(Mutex::new(None));
    let seen = Arc::clone(&name);
    let stop = move || {
        seen.lock()
            .unwrap()
            .get_or_insert_with(|| std::thread::current().name().map(str::to_string));
        false
    };
    block_on(lay_out(request_bytes("one-empty-domain", 1), stop)).unwrap();
    let name = name.lock().unwrap().clone().flatten().unwrap_or_default();
    assert!(name.starts_with("open-vault-layout-"), "{name}");
}

/// The first ask is `lay_out`'s own before decoding; the second is the layout's first check.
#[test]
fn a_job_that_panics_answers_seeded_not_a_rejection() {
    let asked = AtomicUsize::new(0);
    let stop = move || {
        if asked.fetch_add(1, Ordering::SeqCst) >= 1 {
            panic!("a layout made to fail");
        }
        false
    };
    let body = request_bytes("repo-vault", 1);
    let (_, ids) = decode_request(&body).unwrap();
    let reply = decode_reply(&block_on(lay_out(body, stop)).unwrap(), &ids).unwrap();
    assert_eq!(reply.outcome, Outcome::Seeded);
}

#[test]
fn a_newer_number_makes_the_older_job_answer_cancelled() {
    let vaults = Arc::new(OpenVaults::default());
    let older = vaults.begin_layout("main", RequestKind::Layout, 1).unwrap();
    let (started, wait_started) = channel();
    let (release, wait_release) = channel();
    let job = std::thread::spawn(move || {
        let deadline = Instant::now() + LAYOUT_DEADLINE;
        let stop = held(started, wait_release, stop_when(older, deadline));
        block_on(lay_out(request_bytes("repo-vault", 1), stop))
    });
    wait_started.recv().unwrap();
    vaults.begin_layout("main", RequestKind::Layout, 2).unwrap();
    release.send(()).unwrap();
    assert_eq!(job.join().unwrap(), Err(OpenVaultError::Cancelled));
}

#[test]
fn numbers_are_per_window_and_a_late_one_is_refused() {
    let vaults = OpenVaults::default();
    let main = vaults.begin_layout("main", RequestKind::Layout, 4).unwrap();
    let other = vaults
        .begin_layout("other", RequestKind::Layout, 1)
        .unwrap();
    assert_eq!(
        vaults
            .begin_layout("main", RequestKind::Layout, 3)
            .unwrap_err(),
        OpenVaultError::Cancelled
    );
    assert_eq!(
        vaults
            .begin_layout("main", RequestKind::Layout, 4)
            .unwrap_err(),
        OpenVaultError::Cancelled
    );
    assert!(!main.is_cancelled() && !other.is_cancelled());
}

/// A hex board's or a tree's request over one project and nothing else.
fn bare_view_request(view: View, number: u32) -> Vec<u8> {
    let word = |value: u32| value.to_le_bytes();
    let mut body = [&[view.tag()][..], &word(number), &word(1), &word(1), b"p"].concat();
    body.extend([&word(1)[..], &word(0), &[0], &word(0)].concat());
    if view == View::Hex {
        body.extend([&1.35_f64.to_le_bytes()[..], &[0]].concat());
    }
    body
}

/// The views share the command and nothing else: a number one has used is free for the next, and
/// the newest picture of one never stops another's.
#[test]
fn each_view_is_answered_and_numbered_by_itself() {
    let vaults = OpenVaults::default();
    let flat = vaults.begin_layout("main", RequestKind::Layout, 1).unwrap();
    for view in [View::Hex, View::Tree] {
        let body = bare_view_request(view, 1);
        let reply = block_on(answer_layout(&vaults, "main", &body, Instant::now())).unwrap();
        assert_eq!(reply[..5], body[..5]);
        assert_eq!(
            block_on(answer_layout(&vaults, "main", &body, Instant::now())),
            Err(OpenVaultError::Cancelled)
        );
    }
    assert!(!flat.is_cancelled());
}

#[test]
fn a_reload_forgets_the_windows_numbers_and_cancels_its_job() {
    let vaults = OpenVaults::default();
    let before = vaults.begin_layout("main", RequestKind::Layout, 9).unwrap();
    let other = vaults
        .begin_layout("other", RequestKind::Layout, 9)
        .unwrap();
    vaults.forget_window("main");
    assert!(before.is_cancelled());
    assert!(!other.is_cancelled());
    let after = vaults.begin_layout("main", RequestKind::Layout, 1).unwrap();
    assert!(!after.is_cancelled());
}

/// A new open of a folder leaves the window's layout alone: a layout carries its own input.
#[test]
fn a_new_open_does_not_cancel_a_layout() {
    let vaults = OpenVaults::default();
    let layout = vaults.begin_layout("main", RequestKind::Layout, 1).unwrap();
    for _ in 0..2 {
        vaults
            .accept_snapshot(
                "main",
                SnapshotMessage {
                    open_id: 0,
                    snapshot: GraphSnapshot::default(),
                },
            )
            .unwrap();
    }
    assert!(!layout.is_cancelled());
}

/// The deadline counts from the request's arrival: one that arrived a deadline ago is cancelled
/// before it starts, and one that just arrived, of the same window, is answered.
#[test]
fn a_request_that_arrived_a_deadline_ago_answers_cancelled() {
    let vaults = OpenVaults::default();
    let arrived = Instant::now()
        .checked_sub(LAYOUT_DEADLINE)
        .expect("the clock reaches back one deadline");
    assert_eq!(
        block_on(answer_layout(
            &vaults,
            "main",
            &request_bytes("repo-vault", 1),
            arrived
        )),
        Err(OpenVaultError::Cancelled)
    );
    assert!(
        block_on(answer_layout(
            &vaults,
            "main",
            &request_bytes("repo-vault", 2),
            Instant::now()
        ))
        .is_ok()
    );
}

#[test]
fn a_layout_past_its_deadline_answers_cancelled_never_seeded() {
    let vaults = OpenVaults::default();
    let cancellation = vaults.begin_layout("main", RequestKind::Layout, 1).unwrap();
    assert_eq!(
        block_on(lay_out(
            request_bytes("repo-vault", 1),
            stop_when(cancellation, Instant::now())
        )),
        Err(OpenVaultError::Cancelled)
    );
}

/// The deadline passes while the layout runs: the job asked before decoding, then stops at a
/// later check with `cancelled`.
#[test]
fn a_deadline_reached_mid_layout_answers_cancelled() {
    let vaults = OpenVaults::default();
    let cancellation = vaults.begin_layout("main", RequestKind::Layout, 1).unwrap();
    let deadline = Instant::now() + Duration::from_secs(3600);
    let until = stop_when(cancellation, deadline);
    let asked = AtomicUsize::new(0);
    let stop = move || {
        // Past the deadline from the third ask on, as a clock would be.
        asked.fetch_add(1, Ordering::SeqCst) >= 2 || until()
    };
    assert_eq!(
        block_on(lay_out(request_bytes("synth-2000", 1), stop)),
        Err(OpenVaultError::Cancelled)
    );
}

fn opened_for_search(vaults: &OpenVaults) -> OpenVaultIdentity {
    vaults
        .accept_snapshot(
            "main",
            SnapshotMessage {
                open_id: 0,
                snapshot: GraphSnapshot {
                    node_ids: vec!["capability:order".into()],
                    node_kinds: vec![NodeKind::Capability],
                    node_names: vec![vec!["Order flow".into()]],
                    node_summaries: vec![String::new()],
                    node_projects: vec![Vec::new()],
                    ..GraphSnapshot::default()
                },
            },
        )
        .unwrap()
}

#[test]
fn a_search_answers_while_a_layout_is_held() {
    let vaults = Arc::new(OpenVaults::default());
    let identity = opened_for_search(&vaults);
    let (started, wait_started) = channel();
    let (release, wait_release) = channel();
    let layout = std::thread::spawn(move || {
        block_on(lay_out(
            request_bytes("repo-vault", 1),
            held(started, wait_release, never),
        ))
    });
    wait_started.recv().unwrap();
    let stamp = RequestStamp {
        open_id: identity.open_id,
        revision: identity.revision,
        request: 1,
    };
    let (snapshot, cancellation) = vaults
        .begin_request(
            "main",
            stamp,
            crate::open_vault::protocol::RequestKind::Search,
        )
        .unwrap();
    let request = SearchRequest {
        stamp,
        query: "order".into(),
        kinds: Vec::new(),
        project_ids: Vec::new(),
        limit: 5,
    };
    let reply = block_on(run_on(Pool::Search, move || {
        search_snapshot(&snapshot, &request, &cancellation)
    }))
    .unwrap();
    assert_eq!(reply.total, 1);
    release.send(()).unwrap();
    assert!(layout.join().unwrap().is_ok());
}

#[test]
fn a_layout_panic_keeps_its_message_out_of_the_logs() {
    assert!(withholds_message(Some("open-vault-layout-0"), None));
    assert!(withholds_message(
        None,
        Some("crates/map-layout/src/fit.rs")
    ));
    assert!(withholds_message(
        Some("unnamed"),
        Some("crates\\map-layout\\src\\clustered.rs")
    ));
    assert!(!withholds_message(
        Some("open-vault-search-0"),
        Some("src/open_vault/search.rs")
    ));
    assert!(!withholds_message(None, None));
}

fn mock_window() -> tauri::WebviewWindow<tauri::test::MockRuntime> {
    let app = tauri::test::mock_builder()
        .manage(OpenVaults::default())
        .invoke_handler(tauri::generate_handler![super::open_vault_layout])
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    tauri::WebviewWindowBuilder::new(&app, "main", Default::default())
        .build()
        .unwrap()
}

fn invoke_layout(
    window: &tauri::WebviewWindow<tauri::test::MockRuntime>,
    body: Vec<u8>,
) -> Result<tauri::ipc::InvokeResponseBody, serde_json::Value> {
    tauri::test::get_ipc_response(
        window,
        tauri::webview::InvokeRequest {
            cmd: "open_vault_layout".into(),
            callback: tauri::ipc::CallbackFn(0),
            error: tauri::ipc::CallbackFn(1),
            // The app's own origin on each platform; another origin is refused by the ACL.
            url: if cfg!(windows) {
                "http://tauri.localhost"
            } else {
                "tauri://localhost"
            }
            .parse()
            .unwrap(),
            body: tauri::ipc::InvokeBody::Raw(body),
            headers: Default::default(),
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
}

/// Through Tauri's own IPC: raw bytes in, raw bytes out, and a refusal as its code alone.
#[test]
fn the_command_answers_raw_bytes_and_rejects_with_a_code() {
    let window = mock_window();
    let body = request_bytes("repo-vault", 1);
    let (_, ids) = decode_request(&body).unwrap();
    let answered = invoke_layout(&window, body);
    let Ok(tauri::ipc::InvokeResponseBody::Raw(reply)) = answered else {
        panic!("no raw reply: {:?}", answered.err());
    };
    assert_eq!(
        decode_reply(&reply, &ids).unwrap().outcome,
        Outcome::Settled
    );
    for (body, code) in [
        (request_bytes("repo-vault", 1), "cancelled"),
        (vec![1, 2, 0, 0, 0], "layout-malformed"),
    ] {
        match invoke_layout(&window, body) {
            Err(serde_json::Value::String(refused)) => assert_eq!(refused, code),
            _ => panic!("{code}: not refused with its code"),
        }
    }
}
