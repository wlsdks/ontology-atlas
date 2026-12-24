use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use map_layout::wire::{
    FlatSettings, Outcome, Reply, View, answer_flat, decode_reply, write_settings,
};
use map_layout::{Pins, Point};
use map_model::wire::{HeldGraph, write_carried, write_held};
use map_model::{Concept, ConceptKind, MapRows, Relation, RelationType};
use open_folder::{FolderEvent, FolderMessage, PathBatch};

use super::{
    LAYOUT_DEADLINE, LAYOUT_REQUEST_BYTES_MAX, answer_layout, lay_out, request_head, stop_when,
    withholds_message,
};
use crate::open_vault::OpenVaults;
use crate::open_vault::pool::{Pool, run_on};
use crate::open_vault::protocol::{OpenVaultError, OpenVaultIdentity, RequestKind, RequestStamp};
use crate::open_vault::search::{SearchRequest, search_snapshot};
use crate::open_vault::session::HeldFolders;
use crate::open_vault::snapshot::{GraphSnapshot, NodeKind, SnapshotMessage};

/// The goldens `map-layout` keeps, with the digests of their positions' bits stored beside them,
/// so this lane holds the bytes the crate's own lane holds.
#[path = "../../crates/map-layout/tests/golden_input/mod.rs"]
mod golden_input;

const WAIT: Duration = Duration::from_secs(20);

fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
    tauri::async_runtime::block_on(future)
}

/// A folder of one project, four domains and `capabilities` capabilities, each needing the next.
fn rows(capabilities: usize) -> MapRows {
    let concept = |kind, name: String| Concept {
        id: format!("{kind:?}:{name}").into(),
        name: name.into(),
        kind,
    };
    let domain = |at: usize| format!("{:?}:{}", ConceptKind::Domain, at % 4);
    let capability = |at: usize| format!("{:?}:{at}", ConceptKind::Capability);
    let relation = |from: String, to: String, relation_type| Relation {
        from: from.into(),
        to: to.into(),
        relation_type,
    };
    let mut concepts = vec![concept(ConceptKind::Project, "shop".into())];
    concepts.extend((0..4).map(|at| concept(ConceptKind::Domain, at.to_string())));
    concepts.extend((0..capabilities).map(|at| concept(ConceptKind::Capability, at.to_string())));
    let mut relations = Vec::new();
    for at in 0..capabilities {
        relations.push(relation(domain(at), capability(at), RelationType::Contains));
        let next = capability((at + 1) % capabilities);
        relations.push(relation(capability(at), next, RelationType::DependsOn));
    }
    MapRows {
        concepts,
        relations,
    }
}

fn settings() -> FlatSettings {
    FlatSettings {
        tokens: golden_input::read_case("one-empty-domain").tokens,
        frame: None,
        pins: None,
    }
}

/// A Flat request that carries its folder, and the table of its reply.
fn flat_body(number: u32, rows: &MapRows, settings: &FlatSettings) -> (Vec<u8>, Vec<String>) {
    let mut table: Vec<String> = rows.concepts.iter().map(|c| c.id.to_string()).collect();
    let concepts = table.len();
    let mut places: HashMap<String, u32> = table.iter().cloned().zip(0..).collect();
    let mut part = map_layout::wire::bytes::Writer::default();
    write_settings(&mut part, settings, &mut |id| {
        let next = u32::try_from(table.len()).unwrap();
        *places.entry(id.to_string()).or_insert_with(|| {
            table.push(id.to_string());
            next
        })
    });
    let beside: Vec<&str> = table[concepts..].iter().map(String::as_str).collect();
    let mut out = write_carried(View::Flat, number, rows, None, &beside);
    out.bytes.extend_from_slice(&part.bytes);
    (out.bytes, table)
}

fn body(number: u32) -> Vec<u8> {
    flat_body(number, &rows(60), &settings()).0
}

fn reply_of(bytes: &[u8]) -> Reply {
    decode_reply(bytes, &flat_body(1, &rows(60), &settings()).1).unwrap()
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
fn a_body_too_large_of_another_format_or_too_short_is_refused_before_decoding() {
    let layout = Ok((Some(RequestKind::Layout), 263));
    let mut body = vec![View::Flat.tag(), 7, 1, 0, 0];
    assert_eq!(request_head(&body), layout);
    body.resize(LAYOUT_REQUEST_BYTES_MAX, 0);
    assert_eq!(request_head(&body), layout);
    body.push(0);
    assert_eq!(request_head(&body), Err(OpenVaultError::LayoutMalformed));
    for other in [&[1, 7, 0, 0, 0][..], &[View::Flat.tag(), 7, 0, 0]] {
        assert_eq!(request_head(other), Err(OpenVaultError::LayoutMalformed));
    }
}

/// The cap leaves room for a folder much larger than the largest real request, its graph carried
/// and every concept pinned.
#[test]
fn the_largest_folders_request_fits_the_cap_many_times_over() {
    let case = golden_input::read_case("synth-20000");
    let concept = |id: &String| Concept {
        id: id.as_str().into(),
        name: id.as_str().into(),
        kind: ConceptKind::Element,
    };
    let concepts: Vec<Concept> = case.expected.ids.iter().map(concept).collect();
    let relation = |at: usize| Relation {
        from: concepts[at % concepts.len()].id.clone(),
        to: concepts[0].id.clone(),
        relation_type: RelationType::DependsOn,
    };
    let rows = MapRows {
        relations: (0..2 * concepts.len()).map(relation).collect(),
        concepts,
    };
    let at = |id: &String| (id.clone(), Point { x: 1.0, y: 1.0 });
    let settings = FlatSettings {
        tokens: case.tokens,
        frame: case.frame,
        pins: Some(Pins {
            positions: case.expected.ids.iter().map(at).collect(),
            seeds: HashMap::new(),
            compact_titles: false,
            fitted_at: None,
            names: Vec::new(),
        }),
    };
    let largest = flat_body(1, &rows, &settings).0.len();
    assert!(
        largest * 6 < LAYOUT_REQUEST_BYTES_MAX,
        "{largest} bytes against a cap of {LAYOUT_REQUEST_BYTES_MAX}"
    );
}

#[test]
fn malformed_bytes_reject_layout_malformed() {
    let mut cut = body(1);
    cut.truncate(cut.len() / 2);
    for malformed in [cut, vec![1, 1, 0, 0, 0]] {
        assert_eq!(
            block_on(lay_out(malformed, None, never)),
            Err(OpenVaultError::LayoutMalformed)
        );
    }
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
        Some(44.800_000_000_000_004_f64.to_bits())
    );
    let request = golden_input::flat_request(&case, 3);
    let ids = request.ids.clone();
    let answered = block_on(run_on(Pool::Layout, move || {
        let reply = answer_flat(&request, Pool::Layout.threads(), &never);
        reply.map_err(|_| OpenVaultError::LayoutFailed)
    }));
    let reply = decode_reply(&answered.unwrap(), &ids).unwrap();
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
    block_on(lay_out(body(1), None, stop)).unwrap();
    let name = name.lock().unwrap().clone().flatten().unwrap_or_default();
    assert!(name.starts_with("open-vault-layout-"), "{name}");
}

/// The first ask is `lay_out`'s own before decoding; the second is the layout's first check.
#[test]
fn a_job_that_panics_answers_seeded_not_a_rejection() {
    let asked = AtomicUsize::new(0);
    let stop = move || {
        assert!(
            asked.fetch_add(1, Ordering::SeqCst) < 1,
            "a layout made to fail"
        );
        false
    };
    let reply = reply_of(&block_on(lay_out(body(1), None, stop)).unwrap());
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
        block_on(lay_out(body(1), None, stop))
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

/// A hex board's request over the same folder.
fn hex_body(number: u32) -> Vec<u8> {
    let mut out = write_carried(View::Hex, number, &rows(6), None, &[]);
    out.f64(1.35);
    out.flag(false);
    out.bytes
}

fn asked(
    vaults: &OpenVaults,
    folders: &HeldFolders,
    body: &[u8],
) -> Result<Vec<u8>, OpenVaultError> {
    block_on(answer_layout(vaults, folders, "main", body, Instant::now()))
}

/// The views share the command and nothing else: a number one has used is free for the next, and
/// the newest picture of one never stops another's.
#[test]
fn each_view_is_answered_and_numbered_by_itself() {
    let (vaults, folders) = (OpenVaults::default(), HeldFolders::default());
    let flat = vaults.begin_layout("main", RequestKind::Layout, 1).unwrap();
    let body = hex_body(1);
    let reply = asked(&vaults, &folders, &body).unwrap();
    assert_eq!(reply[..5], body[..5]);
    assert_eq!(
        asked(&vaults, &folders, &body),
        Err(OpenVaultError::Cancelled)
    );
    assert!(!flat.is_cancelled());
}

/// A model outdates no layout and is outdated by none, so the same number is answered twice.
#[test]
fn a_model_is_answered_whatever_its_number() {
    let (vaults, folders) = (OpenVaults::default(), HeldFolders::default());
    let flat = vaults.begin_layout("main", RequestKind::Layout, 5).unwrap();
    let model = write_carried(View::Model, 1, &rows(6), None, &[]).bytes;
    for _ in 0..2 {
        assert_eq!(asked(&vaults, &folders, &model).unwrap()[..5], model[..5]);
    }
    assert!(!flat.is_cancelled());
}

/// A folder on disk held for `main` as open 7, and its messages.
fn held_shop(folders: &HeldFolders) -> (tempfile::TempDir, Receiver<FolderMessage>) {
    let dir = tempfile::tempdir().unwrap();
    for (path, text) in [
        ("shop.md", "---\nkind: project\ntitle: Shop\n---\n"),
        ("orders.md", "---\nkind: domain\ntitle: Orders\n---\n"),
        (
            "pay.md",
            "---\nkind: capability\ntitle: Pay\ndomain: orders\n---\n",
        ),
        (
            "ship.md",
            "---\nkind: capability\ntitle: Ship\ndomain: orders\ndepends_on: [pay]\n---\n",
        ),
    ] {
        std::fs::write(dir.path().join(path), text).unwrap();
    }
    let root = confined_files::VaultRoot::open(&crate::verbatim::canonicalize(dir.path()).unwrap())
        .unwrap();
    let (sender, inbox) = channel();
    let receiver = move |message: FolderMessage| {
        let _ = sender.send(message);
    };
    let cancellation = Arc::new(open_folder::Cancellation::default());
    folders
        .start("main", root, 7, cancellation, Box::new(receiver))
        .unwrap();
    wait_for(&inbox, |event| matches!(event, FolderEvent::Ready));
    (dir, inbox)
}

fn wait_for(inbox: &Receiver<FolderMessage>, is_last: impl Fn(&FolderEvent) -> bool) {
    while !is_last(&inbox.recv_timeout(WAIT).expect("a message").event) {}
}

/// A Flat request about the folder the app holds, which names it and carries nothing of it.
fn held_body(number: u32, open_id: u32, revision: u32, concepts: usize) -> Vec<u8> {
    let held = HeldGraph {
        open_id,
        revision,
        language: "en",
    };
    let mut out = write_held(View::Flat, number, held, concepts, None, &[]);
    write_settings(&mut out, &settings(), &mut |id| panic!("{id} is named"));
    out.bytes
}

/// The layout reads the folder the app holds, so the page sends no concept and no relation.
#[test]
fn a_held_folder_is_laid_out_from_the_apps_own_rows() {
    let (vaults, folders) = (OpenVaults::default(), HeldFolders::default());
    let (_dir, _inbox) = held_shop(&folders);
    let reply = asked(&vaults, &folders, &held_body(1, 7, 1, 4)).unwrap();
    let at = OpenVaultIdentity {
        open_id: 7,
        revision: 1,
    };
    let ids: Vec<String> = block_on(folders.ask("main", at, |folder| {
        Ok(folder.concepts().iter().map(|c| c.id.to_string()).collect())
    }))
    .unwrap();
    let reply = decode_reply(&reply, &ids).unwrap();
    assert_eq!(reply.outcome, Outcome::Settled);
    assert_eq!(reply.positions.len(), 4);
    assert_eq!(reply.clusters[0].items.len(), 2);
}

/// A save moved the folder past the picture asked for: the page is told, and asks again about the
/// folder it has by then, instead of drawing one revision's places over another's concepts.
#[test]
fn a_layout_of_a_folder_that_moved_on_is_refused_as_stale() {
    let (vaults, folders) = (OpenVaults::default(), HeldFolders::default());
    let (dir, inbox) = held_shop(&folders);
    std::fs::write(dir.path().join("plan.md"), "---\nkind: domain\n---\n").unwrap();
    let batch = PathBatch {
        paths: vec!["plan.md".into()],
        ..PathBatch::default()
    };
    folders.tell(&crate::verbatim::canonicalize(dir.path()).unwrap(), &batch);
    wait_for(&inbox, |event| matches!(event, FolderEvent::Changed(_)));
    for (number, open_id, revision, code) in [
        (1, 7, 1, OpenVaultError::StaleRevision),
        (2, 6, 1, OpenVaultError::StaleOpen),
    ] {
        let body = held_body(number, open_id, revision, 4);
        assert_eq!(asked(&vaults, &folders, &body), Err(code));
    }
    assert!(asked(&vaults, &folders, &held_body(3, 7, 2, 5)).is_ok());
}

/// The folder's queue hands its rows over and goes on: a save is read while the layout it
/// overtakes still runs.
#[test]
fn a_question_of_the_folder_is_answered_while_its_layout_is_held() {
    let folders = HeldFolders::default();
    let (_dir, _inbox) = held_shop(&folders);
    let body = held_body(1, 7, 1, 4);
    let held_map = block_on(super::held_map(&folders, "main", &body)).unwrap();
    let (started, wait_started) = channel();
    let (release, wait_release) = channel();
    let layout = std::thread::spawn(move || {
        block_on(lay_out(body, held_map, held(started, wait_release, never)))
    });
    wait_started.recv().unwrap();
    let at = OpenVaultIdentity {
        open_id: 7,
        revision: 1,
    };
    let concepts = block_on(folders.ask("main", at, |folder| Ok(folder.concepts().len())));
    assert_eq!(concepts, Ok(4));
    release.send(()).unwrap();
    assert!(layout.join().unwrap().is_ok());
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
                &SnapshotMessage {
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
    let (vaults, folders) = (OpenVaults::default(), HeldFolders::default());
    let late = Instant::now()
        .checked_sub(LAYOUT_DEADLINE)
        .expect("the clock reaches back one deadline");
    assert_eq!(
        block_on(answer_layout(&vaults, &folders, "main", &body(1), late)),
        Err(OpenVaultError::Cancelled)
    );
    assert!(asked(&vaults, &folders, &body(2)).is_ok());
}

#[test]
fn a_layout_past_its_deadline_answers_cancelled_never_seeded() {
    let vaults = OpenVaults::default();
    let cancellation = vaults.begin_layout("main", RequestKind::Layout, 1).unwrap();
    assert_eq!(
        block_on(lay_out(
            body(1),
            None,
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
        block_on(lay_out(body(1), None, stop)),
        Err(OpenVaultError::Cancelled)
    );
}

fn opened_for_search(vaults: &OpenVaults) -> OpenVaultIdentity {
    vaults
        .accept_snapshot(
            "main",
            &SnapshotMessage {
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
        block_on(lay_out(body(1), None, held(started, wait_release, never)))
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
    assert!(withholds_message(
        None,
        Some("crates/map-model/src/wire/mod.rs")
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
        .manage(HeldFolders::default())
        .invoke_handler(tauri::generate_handler![super::open_vault_layout])
        .build(tauri::test::mock_context(tauri::test::noop_assets()))
        .unwrap();
    tauri::WebviewWindowBuilder::new(&app, "main", tauri::WebviewUrl::default())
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
            headers: reqwest::header::HeaderMap::default(),
            invoke_key: tauri::test::INVOKE_KEY.to_string(),
        },
    )
}

/// Through Tauri's own IPC: raw bytes in, raw bytes out, and a refusal as its code alone.
#[test]
fn the_command_answers_raw_bytes_and_rejects_with_a_code() {
    let window = mock_window();
    let answered = invoke_layout(&window, body(1));
    let Ok(tauri::ipc::InvokeResponseBody::Raw(reply)) = answered else {
        panic!("no raw reply: {:?}", answered.err());
    };
    assert_eq!(reply_of(&reply).outcome, Outcome::Settled);
    for (body, code) in [
        (body(1), "cancelled"),
        (vec![1, 2, 0, 0, 0], "layout-malformed"),
        (held_body(2, 7, 1, 4), "stale-open"),
    ] {
        match invoke_layout(&window, body) {
            Err(serde_json::Value::String(refused)) => assert_eq!(refused, code),
            _ => panic!("{code}: not refused with its code"),
        }
    }
}
