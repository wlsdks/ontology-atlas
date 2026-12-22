//! The app's side of the worker, against a fake worker on a thread.

use super::super::client::{
    BuiltinModel, Launch, Limits, WorkerState, check_in_worker, convert_in_worker,
};
use super::super::protocol::{MAX_ANSWER_BYTES, Reply, encode_reply, encode_vectors, write_frame};
use super::fake_worker::{DIMENSIONS, Log, ScriptedLaunch, ThreadLaunch, vector_of};
use super::*;
use crate::llm::embed::turn_wait;

fn plan(passages: usize, chars: usize) -> BuildPlan {
    BuildPlan {
        files: 1,
        passages,
        chars,
    }
}

const QUICK: Limits = Limits {
    hello: Duration::from_secs(5),
    load: Duration::from_secs(5),
    batch: Duration::from_secs(5),
    question: Duration::from_secs(5),
    stop: Duration::from_millis(500),
    exit: Duration::from_secs(2),
};

fn model_with(launch: impl Launch + 'static) -> BuiltinModel {
    let store = no_store();
    BuiltinModel::with_launch(store, Box::new(launch), QUICK, DIMENSIONS)
}

/// A model on a fake worker, and the fake's log.
fn fake() -> (BuiltinModel, Arc<Log>, Arc<super::fake_worker::Gate>) {
    let launch = ThreadLaunch::new();
    let (log, gate) = (launch.log.clone(), launch.gate.clone());
    (model_with(launch), log, gate)
}

fn launches(log: &Log) -> usize {
    log.launches.load(Ordering::SeqCst)
}

fn wait_until(what: &str, done: impl Fn() -> bool) {
    let started = Instant::now();
    while !done() {
        assert!(started.elapsed() < Duration::from_secs(5), "{what}");
        std::thread::sleep(Duration::from_millis(2));
    }
}

#[test]
fn a_build_loads_its_worker_before_it_sends_and_answers_within_the_batch_caps() {
    let (model, log, _) = fake();
    let vault = temp_dir("build-vault");
    let embedder: &dyn Embedder = &model;
    let mut session = embedder.start_build(&vault, plan(3, 200)).unwrap();
    assert_eq!(model.state(), WorkerState::Loaded);
    assert!(log.texts.lock().unwrap().is_empty());

    let vectors = session
        .embed_batch(&["search meaning", "검색 의미"])
        .unwrap();
    assert_eq!(
        vectors,
        vec![vector_of("search meaning"), vector_of("검색 의미")]
    );
    let too_many = vec!["passage"; crate::llm::embed::MAX_BATCH_PASSAGES + 1];
    assert_eq!(
        session.embed_batch(&too_many),
        Err(EmbedError::BatchTooLarge)
    );
    session.finish(RunEnd::Complete).unwrap();
    assert_eq!(model.state(), WorkerState::Loaded);
    assert!(model.idle_for().is_some());
    fs::remove_dir_all(&vault).ok();
}

/// A folder whose `.ontology-atlas` cannot hold anything: a plain file stands in its place.
fn unwritable_atlas_folder(tag: &str) -> crate::test_folder::TestFolder {
    let vault = temp_dir(tag);
    fs::write(vault.join(".ontology-atlas"), b"").unwrap();
    vault
}

#[test]
fn the_built_in_model_prepares_and_answers_in_a_folder_it_cannot_write_and_writes_nothing() {
    let (model, log, _) = fake();
    let vault = unwritable_atlas_folder("unwritable-vault");
    let mut session = Embedder::start_build(&model, &vault, plan(2, 100)).unwrap();
    assert_eq!(
        session.embed_batch(&["dawn"]).unwrap(),
        vec![vector_of("dawn")]
    );
    session.finish(RunEnd::Complete).unwrap();
    drop(Embedder::start_build(&model, &vault, plan(1, 10)).unwrap());
    assert_eq!(
        Embedder::embed_query(&model, &vault, "의미 검색").unwrap(),
        vector_of("의미 검색")
    );
    assert_eq!(*log.texts.lock().unwrap(), ["dawn", "의미 검색"]);
    assert_eq!(fs::read(vault.join(".ontology-atlas")).unwrap(), b"");
    assert_eq!(names(&vault), [".ontology-atlas"]);

    // A writable folder gets no line either: nothing left the app's own processes.
    let writable = temp_dir("writable-vault");
    Embedder::embed_query(&model, &writable, "question").unwrap();
    drop(Embedder::start_build(&model, &writable, plan(1, 10)).unwrap());
    assert!(audit_lines(&writable).is_empty());
    assert!(!writable.join(".ontology-atlas").exists());
    fs::remove_dir_all(&vault).ok();
    fs::remove_dir_all(&writable).ok();
}

fn names(dir: &Path) -> Vec<String> {
    let mut names: Vec<String> = fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    names.sort();
    names
}

#[test]
fn a_model_not_prepared_refuses_without_starting_a_worker_or_writing_a_line() {
    let model = BuiltinModel::new(no_store());
    let vault = temp_dir("absent-vault");
    assert!(matches!(
        Embedder::start_build(&model, &vault, plan(1, 10)),
        Err(EmbedError::ModelNotReady)
    ));
    assert!(matches!(
        Embedder::embed_query(&model, &vault, "question"),
        Err(EmbedError::ModelNotReady)
    ));
    assert!(!crate::llm_audit::audit_log_path(&vault).exists());
    assert_eq!(model.state(), WorkerState::NotRunning);
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_worker_that_cannot_load_is_reported_and_gone() {
    let launch = ThreadLaunch {
        fail_load: true,
        ..ThreadLaunch::new()
    };
    let log = launch.log.clone();
    let model = model_with(launch);
    let vault = temp_dir("no-load-vault");
    assert_eq!(
        Embedder::embed_query(&model, &vault, "의미").map(|_| ()),
        Err(EmbedError::ModelNotReady)
    );
    assert_eq!(model.state(), WorkerState::NotRunning);
    assert!(model.worker_id().is_none());
    assert_eq!(log.loads.load(Ordering::SeqCst), 1);
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_release_during_a_build_waits_for_it_and_questions_share_the_one_worker() {
    let (model, log, _) = fake();
    let vault = temp_dir("one-worker-vault");
    let mut session = Embedder::start_build(&model, &vault, plan(2, 100)).unwrap();
    assert!(!model.release(), "released while a build was open");
    assert_eq!(model.state(), WorkerState::Loaded);

    Embedder::embed_query(&model, &vault, "의미 검색").unwrap();
    session.embed_batch(&["dawn wave"]).unwrap();
    assert_eq!(launches(&log), 1, "a second worker was started");
    assert_eq!(log.loads.load(Ordering::SeqCst), 1);

    session.finish(RunEnd::Complete).unwrap();
    assert_eq!(model.state(), WorkerState::NotRunning);
    assert!(model.worker_id().is_none());

    Embedder::embed_query(&model, &vault, "검색").unwrap();
    assert_eq!(launches(&log), 2);
    assert!(model.release());
    assert_eq!(model.state(), WorkerState::NotRunning);
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn warm_returns_at_once_and_state_reads_never_wait_for_the_load() {
    let launch = ThreadLaunch {
        hold_load: true,
        ..ThreadLaunch::new()
    };
    let (log, gate) = (launch.log.clone(), launch.gate.clone());
    let model = Arc::new(model_with(launch));
    let vault = temp_dir("warm-vault");
    model.warm();
    wait_until("the worker starting", || {
        log.loads.load(Ordering::SeqCst) == 1
    });
    assert_eq!(model.state(), WorkerState::Starting);
    std::thread::scope(|scope| {
        let question = scope.spawn(|| Embedder::embed_query(&*model, &vault, "의미"));
        assert_eq!(model.state(), WorkerState::Starting);
        gate.open();
        question.join().unwrap().unwrap();
    });
    assert_eq!(model.state(), WorkerState::Loaded);
    assert_eq!(launches(&log), 1);
    assert!(model.idle_for().is_some());
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_release_asked_for_during_a_load_ends_the_worker_once_it_loads() {
    let launch = ThreadLaunch {
        hold_load: true,
        ..ThreadLaunch::new()
    };
    let (log, gate) = (launch.log.clone(), launch.gate.clone());
    let model = Arc::new(model_with(launch));
    model.warm();
    wait_until("the worker starting", || {
        log.loads.load(Ordering::SeqCst) == 1
    });
    std::thread::scope(|scope| {
        let release = scope.spawn(|| model.release());
        gate.open();
        assert!(release.join().unwrap());
    });
    assert_eq!(model.state(), WorkerState::NotRunning);
    assert!(model.worker_id().is_none());
}

#[test]
fn a_worker_that_dies_mid_batch_fails_the_batch_and_the_next_call_starts_another() {
    let (model, log, _) = fake();
    let vault = temp_dir("die-vault");
    let mut session = Embedder::start_build(&model, &vault, plan(3, 100)).unwrap();
    assert_eq!(
        session.embed_batch(&["dawn", "die"]),
        Err(EmbedError::WorkerExited)
    );
    assert_eq!(model.state(), WorkerState::NotRunning);
    assert_eq!(
        session.embed_batch(&["wave"]).unwrap(),
        vec![vector_of("wave")]
    );
    assert_eq!(launches(&log), 2);
    drop(session);
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_stop_mid_batch_is_answered_as_cancelled_and_keeps_a_worker_that_gave_up() {
    let (model, log, _) = fake();
    let vault = temp_dir("stop-vault");
    let mut session = Embedder::start_build(&model, &vault, plan(4, 100)).unwrap();
    let stop = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let stopping = scope.spawn(|| {
            wait_until("the batch reaching the worker", || {
                !log.texts.lock().unwrap().is_empty()
            });
            stop.store(true, Ordering::SeqCst);
        });
        // Unheeded, the stop leaves the slow text to finish, and the batch answers vectors.
        let result = session.embed_batch_until(&["slow"], &stop);
        stopping.join().unwrap();
        assert_eq!(result, Err(EmbedError::Cancelled));
    });
    assert_eq!(model.state(), WorkerState::Loaded);
    assert_eq!(session.embed_batch(&["wave"]).unwrap().len(), 1);
    assert_eq!(launches(&log), 1);
    drop(session);
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_worker_that_ignores_a_stop_is_killed_and_replaced() {
    let (model, log, _) = fake();
    let vault = temp_dir("hang-vault");
    let mut session = Embedder::start_build(&model, &vault, plan(4, 100)).unwrap();
    let stop = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let stopping = scope.spawn(|| {
            wait_until("the batch reaching the worker", || {
                !log.texts.lock().unwrap().is_empty()
            });
            stop.store(true, Ordering::SeqCst);
        });
        let result = session.embed_batch_until(&["hang"], &stop);
        stopping.join().unwrap();
        assert_eq!(result, Err(EmbedError::Cancelled));
    });
    assert!(log.killed.load(Ordering::SeqCst), "the worker was killed");
    assert_eq!(model.state(), WorkerState::NotRunning);
    assert_eq!(session.embed_batch(&["wave"]).unwrap().len(), 1);
    assert_eq!(launches(&log), 2);
    drop(session);
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn answers_that_are_not_unit_vectors_of_the_model_width_are_refused() {
    for (text, reason) in [
        ("nan", "not-finite"),
        ("long", "not-unit"),
        ("wide", "dimension"),
    ] {
        let (model, log, _) = fake();
        let vault = temp_dir("invalid-vault");
        let mut session = Embedder::start_build(&model, &vault, plan(2, 100)).unwrap();
        assert_eq!(
            session.embed_batch(&[text]),
            Err(EmbedError::ResponseInvalid(reason)),
            "{text}"
        );
        assert_eq!(model.state(), WorkerState::NotRunning, "{text}");
        assert_eq!(launches(&log), 1);
        drop(session);
        fs::remove_dir_all(&vault).ok();
    }
}

fn framed(payload: &[u8]) -> Vec<u8> {
    let mut out = Vec::new();
    write_frame(&mut out, payload).unwrap();
    out
}

#[test]
fn a_broken_or_oversized_answer_ends_the_worker() {
    let oversized = u32::try_from(MAX_ANSWER_BYTES + 1)
        .unwrap()
        .to_le_bytes()
        .to_vec();
    let mut short_vectors = encode_vectors(1, &[vector_of("a")]);
    short_vectors.truncate(short_vectors.len() - 4);
    let wrong_id = encode_vectors(99, &[vector_of("a")]);
    for (tag, answer, error) in [
        ("oversized", oversized, EmbedError::ResponseTooLarge),
        (
            "not-a-frame",
            framed(b"Xgarbage"),
            EmbedError::ResponseInvalid("frame"),
        ),
        (
            "short",
            framed(&short_vectors),
            EmbedError::ResponseInvalid("frame"),
        ),
        (
            "wrong-id",
            framed(&wrong_id),
            EmbedError::ResponseInvalid("id"),
        ),
    ] {
        let model = model_with(ScriptedLaunch::answering(answer));
        let vault = temp_dir("broken-vault");
        let mut session = Embedder::start_build(&model, &vault, plan(1, 10)).unwrap();
        assert_eq!(session.embed_batch(&["a"]), Err(error), "{tag}");
        assert_eq!(model.state(), WorkerState::NotRunning, "{tag}");
        drop(session);
        fs::remove_dir_all(&vault).ok();
    }
}

#[test]
fn a_worker_that_does_not_introduce_itself_is_refused() {
    let mut launch = ScriptedLaunch::answering(Vec::new());
    launch.hello = framed(&encode_reply(&Reply::Hello {
        protocol: "something-else/9".into(),
    }));
    let model = model_with(launch);
    let vault = temp_dir("hello-vault");
    assert_eq!(
        Embedder::embed_query(&model, &vault, "의미").map(|_| ()),
        Err(EmbedError::WorkerStart("hello".into()))
    );
    assert_eq!(model.state(), WorkerState::NotRunning);
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_question_takes_the_turn_before_a_waiting_build_batch() {
    let (model, log, gate) = fake();
    let vault = temp_dir("turn-vault");
    let build = |text: &'static str| {
        let mut session = Embedder::start_build(&model, &vault, plan(1, 10)).unwrap();
        session.embed_batch(&[text]).map(|_| ())
    };
    std::thread::scope(|scope| {
        let holding = scope.spawn(|| build("gate"));
        wait_until("the first batch in the worker", || {
            !log.texts.lock().unwrap().is_empty()
        });
        model.turns.lock().unwrap().clear();
        let waiting_build = scope.spawn(|| build("wave"));
        wait_until("the second build waiting", || model.builds_waiting() == 1);
        let question = scope.spawn(|| Embedder::embed_query(&model, &vault, "의미"));
        wait_until("the question waiting", || model.questions_waiting() == 1);
        gate.open();
        holding.join().unwrap().unwrap();
        waiting_build.join().unwrap().unwrap();
        question.join().unwrap().unwrap();
    });
    // The question, then the second build's start and its batch.
    assert_eq!(*model.turns.lock().unwrap(), [true, false, false]);
    fs::remove_dir_all(&vault).ok();
}

/// Long enough for a wait that polls to look again many times; a wait on the turn signal looks
/// again only after a ring. The signal is process-wide, so other tests' rings loosen the bound:
/// a ratchet against polling, exact only when this test runs alone.
const OBSERVED: Duration = Duration::from_millis(200);

#[test]
fn a_question_waiting_behind_a_batch_looks_again_only_when_a_turn_changes() {
    let (model, log, gate) = fake();
    let vault = temp_dir("question-looks-vault");
    std::thread::scope(|scope| {
        let holding = scope.spawn(|| {
            let mut session = Embedder::start_build(&model, &vault, plan(1, 10)).unwrap();
            session.embed_batch(&["gate"]).map(|_| ())
        });
        wait_until("the batch in the worker", || {
            !log.texts.lock().unwrap().is_empty()
        });
        let rings_before = turn_wait::rings();
        let (answered_tx, answered_rx) = std::sync::mpsc::channel();
        let (model, vault) = (&model, &vault);
        let question = scope.spawn(move || {
            let answer = Embedder::embed_query(model, vault, "의미").map(|_| ());
            let _ = answered_tx.send(());
            (answer, turn_wait::looks_on_this_thread())
        });
        wait_until("the question waiting", || model.questions_waiting() == 1);
        assert!(
            answered_rx.recv_timeout(OBSERVED).is_err(),
            "the question took the turn the batch still held"
        );
        gate.open();
        holding.join().unwrap().unwrap();
        let (answer, looks) = question.join().unwrap();
        let rings = turn_wait::rings() - rings_before;
        assert_eq!(answer, Ok(()));
        assert!(
            looks <= rings + 1,
            "the question looked {looks} times for {rings} rings while it waited"
        );
    });
    fs::remove_dir_all(&vault).ok();
}

#[test]
fn a_conversion_in_a_worker_passes_its_progress_on_and_honours_a_stop() {
    let launch = ThreadLaunch::new();
    let mut seen = Vec::new();
    let stop = AtomicBool::new(false);
    // The stop comes once the worker has reported half; unheeded, the fake gives up waiting and
    // reports the rest.
    let result = convert_in_worker(&launch, QUICK, &stop, &mut |done, total| {
        seen.push((done, total));
        stop.store(true, Ordering::SeqCst);
    });
    assert_eq!(result, Err(EmbedError::Cancelled));
    assert_eq!(seen, [(1, 2)]);

    launch.gate.open();
    seen.clear();
    convert_in_worker(&launch, QUICK, &never(), &mut |done, total| {
        seen.push((done, total));
    })
    .unwrap();
    assert_eq!(seen, [(1, 2), (2, 2)]);
    assert_eq!(launches(&launch.log), 2);
}

#[test]
fn a_check_in_a_worker_answers_and_a_stop_kills_the_worker() {
    let launch = ThreadLaunch::new();
    check_in_worker(&launch, QUICK, &never()).unwrap();
    assert_eq!(launch.log.checks.load(Ordering::SeqCst), 1);

    let held = ThreadLaunch {
        hold_check: true,
        ..ThreadLaunch::new()
    };
    let stop = AtomicBool::new(false);
    let result = std::thread::scope(|scope| {
        let checking = scope.spawn(|| check_in_worker(&held, QUICK, &stop));
        wait_until("the check reaching the worker", || {
            held.log.checks.load(Ordering::SeqCst) == 1
        });
        stop.store(true, Ordering::SeqCst);
        checking.join().unwrap()
    });
    assert_eq!(result, Err(EmbedError::Cancelled));
    // Killed while the check was held: only a kill ends a held fake.
    assert!(held.log.killed.load(Ordering::SeqCst));
    held.gate.open();
}
