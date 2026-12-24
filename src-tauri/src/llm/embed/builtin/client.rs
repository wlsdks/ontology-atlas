// The app's side of the model worker: at most one runs, it ends on `release`, on
// drop or when idle, and every worker that ends is collected. Every answer is
// checked before anyone stores it.

mod connection;
mod process;

use super::audit::RunEnd;
use super::infer::{self, ModelRuntime};
use super::protocol::{Answer, Reply, Request};
use super::{MODEL_NAME, ModelStore, pins};
use crate::llm::embed::turn_wait::{self, HandBack};
use crate::llm::embed::{
    BuildPlan, EmbedError, EmbedSession, Embedder, MAX_BATCH_BYTES, MAX_BATCH_PASSAGES,
    check_passages,
};
use connection::{Connection, Wait, checked, from_worker};
use std::ops::{Deref, DerefMut};
use std::path::Path;
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, TryLockError};
use std::time::{Duration, Instant};

pub(crate) use connection::{check_in_worker, convert_in_worker};
pub(crate) use process::{Launch, SelfLaunch};
#[cfg(test)]
pub(crate) use process::{Process, Spawned, spawn_piped};

/// How long each step may take before the worker is given up.
#[derive(Debug, Clone, Copy)]
pub(crate) struct Limits {
    pub hello: Duration,
    /// Loading, or loading and checking a fresh conversion.
    pub load: Duration,
    pub batch: Duration,
    /// A question from asking for the worker to its answer, a start and a load included.
    pub question: Duration,
    /// After a stop, how long the worker has to give the request up before it is killed.
    pub stop: Duration,
    /// How long an ending worker has to exit before it is killed.
    pub exit: Duration,
}

impl Limits {
    /// Every wait for the worker capped at `left`.
    fn within(self, left: Duration) -> Self {
        Self {
            hello: self.hello.min(left),
            load: self.load.min(left),
            batch: self.batch.min(left),
            ..self
        }
    }
}

/// A search waits no longer for its question's vector (the spec's ten seconds).
pub(crate) const QUESTION_LIMIT: Duration = Duration::from_secs(10);

pub(crate) const LIMITS: Limits = Limits {
    hello: Duration::from_secs(10),
    load: Duration::from_secs(120),
    batch: Duration::from_secs(120),
    question: QUESTION_LIMIT,
    stop: Duration::from_secs(1),
    exit: Duration::from_secs(2),
};

/// What the screen shows; reading it never waits.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum WorkerState {
    NotRunning,
    Starting,
    Loaded,
}

const NOT_RUNNING: u64 = 0;
const STARTING: u64 = 1;
const LOADED: u64 = 2;

/// The worker's generation and its state in one word, so a worker that ended
/// can only mark itself, never the one started after it.
fn word(generation: u64, state: u64) -> u64 {
    generation << 2 | state
}

/// Marks worker `generation` not running, unless a later worker took its place.
fn mark_ended(state: &AtomicU64, generation: u64) {
    for from in [STARTING, LOADED] {
        let _ = state.compare_exchange(
            word(generation, from),
            word(generation, NOT_RUNNING),
            Ordering::SeqCst,
            Ordering::SeqCst,
        );
    }
}

/// The worker for one request; handing it back wakes a request waiting for it.
struct WorkerTurn<'m> {
    slot: MutexGuard<'m, Option<Connection>>,
    _handed_back: HandBack,
}

impl<'m> WorkerTurn<'m> {
    fn new(slot: MutexGuard<'m, Option<Connection>>) -> Self {
        Self {
            slot,
            _handed_back: HandBack,
        }
    }
}

impl Deref for WorkerTurn<'_> {
    type Target = Option<Connection>;

    fn deref(&self) -> &Option<Connection> {
        &self.slot
    }
}

impl DerefMut for WorkerTurn<'_> {
    fn deref_mut(&mut self) -> &mut Option<Connection> {
        &mut self.slot
    }
}

/// The worker's lock if it is free now, never waiting for it.
fn free_slot(worker: &Mutex<Option<Connection>>) -> Option<MutexGuard<'_, Option<Connection>>> {
    match worker.try_lock() {
        Ok(slot) => Some(slot),
        Err(TryLockError::Poisoned(poisoned)) => Some(poisoned.into_inner()),
        Err(TryLockError::WouldBlock) => None,
    }
}

/// The built-in model, run in a worker process. Builds and questions share the
/// one worker; a question takes the next turn before a build's next batch.
pub(crate) struct BuiltinModel {
    store: ModelStore,
    launch: Box<dyn Launch>,
    limits: Limits,
    dimensions: usize,
    /// Refuses before starting a worker when the store is not ready.
    precheck: bool,
    /// Held for one whole request, never by a state read.
    worker: Mutex<Option<Connection>>,
    state: Arc<AtomicU64>,
    generation: AtomicU64,
    questions_waiting: AtomicUsize,
    /// Open builds; a release waits for the last one.
    sessions: AtomicUsize,
    release_pending: AtomicBool,
    last_used: Mutex<Option<Instant>>,
    reported: Mutex<Option<ModelRuntime>>,
    /// Who took each turn, `true` for a question.
    #[cfg(test)]
    pub turns: Mutex<Vec<bool>>,
    #[cfg(test)]
    builds_waiting: AtomicUsize,
}

impl BuiltinModel {
    pub(crate) const NAME: &'static str = MODEL_NAME;
    pub(crate) const DIMENSIONS: usize = pins::DIMENSIONS;
    /// A worker nobody asks ends itself after this long.
    pub(crate) const WORKER_IDLE: Duration = super::worker::WORKER_IDLE;

    /// The app's one model, in the store its worker looks in too; made without starting a worker.
    pub(crate) fn of_the_app() -> Result<Self, EmbedError> {
        let store =
            super::worker::app_store().ok_or_else(|| EmbedError::Store("no-data-dir".into()))?;
        Ok(Self::new(store))
    }

    /// What a download from nothing fetches.
    pub(crate) fn download_bytes() -> u64 {
        ModelStore::download_bytes()
    }

    /// What the model keeps on the disk once it is ready.
    pub(crate) fn kept_bytes() -> u64 {
        ModelStore::kept_bytes()
    }

    pub(crate) fn new(store: ModelStore) -> Self {
        let mut model = Self::with_launch(store, Box::new(SelfLaunch), LIMITS, pins::DIMENSIONS);
        model.precheck = true;
        model
    }

    pub(crate) fn with_launch(
        store: ModelStore,
        launch: Box<dyn Launch>,
        limits: Limits,
        dimensions: usize,
    ) -> Self {
        Self {
            store,
            launch,
            limits,
            dimensions,
            precheck: false,
            worker: Mutex::new(None),
            state: Arc::new(AtomicU64::new(word(0, NOT_RUNNING))),
            generation: AtomicU64::new(0),
            questions_waiting: AtomicUsize::new(0),
            sessions: AtomicUsize::new(0),
            release_pending: AtomicBool::new(false),
            last_used: Mutex::new(None),
            reported: Mutex::new(None),
            #[cfg(test)]
            turns: Mutex::new(Vec::new()),
            #[cfg(test)]
            builds_waiting: AtomicUsize::new(0),
        }
    }

    pub(crate) fn store(&self) -> &ModelStore {
        &self.store
    }

    pub(crate) fn state(&self) -> WorkerState {
        match self.state.load(Ordering::SeqCst) & 3 {
            STARTING => WorkerState::Starting,
            LOADED => WorkerState::Loaded,
            _ => WorkerState::NotRunning,
        }
    }

    /// Where the model runs and what it needs: as the worker reported it, or
    /// before any worker loaded, what this platform uses.
    pub(crate) fn runtime(&self) -> ModelRuntime {
        lock(&self.reported).unwrap_or_else(infer::expected_runtime)
    }

    /// Time since the worker loaded or last answered; `None` before either.
    pub(crate) fn idle_for(&self) -> Option<Duration> {
        lock(&self.last_used).map(|at| at.elapsed())
    }

    /// Starts and loads a worker on another thread and returns at once; cancels a
    /// release still waiting for a build.
    pub(crate) fn warm(self: &Arc<Self>) {
        self.release_pending.store(false, Ordering::SeqCst);
        if self.state() != WorkerState::NotRunning {
            return;
        }
        let model = self.clone();
        std::thread::spawn(move || {
            let mut slot = model.turn();
            let _ = model.connected(&mut slot, model.limits);
            model.apply_pending(&mut slot);
        });
    }

    /// Ends the worker now and returns `true`, or, while a build is open, when the
    /// last build ends and returns `false`.
    pub(crate) fn release(&self) -> bool {
        self.release_pending.store(true, Ordering::SeqCst);
        if self.sessions.load(Ordering::SeqCst) > 0 {
            return false;
        }
        let mut slot = self.hold_worker();
        if self.sessions.load(Ordering::SeqCst) > 0 {
            return false;
        }
        self.end(&mut slot);
        self.release_pending.store(false, Ordering::SeqCst);
        true
    }

    #[cfg(test)]
    pub(crate) fn builds_waiting(&self) -> usize {
        self.builds_waiting.load(Ordering::SeqCst)
    }

    #[cfg(test)]
    pub(crate) fn questions_waiting(&self) -> usize {
        self.questions_waiting.load(Ordering::SeqCst)
    }

    #[cfg(test)]
    pub(crate) fn worker_id(&self) -> Option<u32> {
        let slot = self.hold_worker();
        let connection = slot.as_ref()?;
        let id = lock(&connection.process).id();
        Some(id)
    }

    fn touch(&self) {
        *lock(&self.last_used) = Some(Instant::now());
    }

    /// The worker waited for as a plain lock, outside the question-first order: for an end, a
    /// delete or a test's look.
    fn hold_worker(&self) -> WorkerTurn<'_> {
        WorkerTurn::new(lock(&self.worker))
    }

    /// The worker for a question, which goes before a build's next batch; `None` once
    /// `deadline` passed without it.
    fn question_turn(&self, deadline: Instant) -> Option<WorkerTurn<'_>> {
        self.questions_waiting.fetch_add(1, Ordering::SeqCst);
        let slot =
            turn_wait::wait_until_or(deadline, || free_slot(&self.worker)).map(WorkerTurn::new);
        self.questions_waiting.fetch_sub(1, Ordering::SeqCst);
        if slot.is_none() {
            // A build that waited for no question to be waiting may go now.
            turn_wait::ring();
        }
        #[cfg(test)]
        if slot.is_some() {
            lock(&self.turns).push(true);
        }
        slot
    }

    /// The worker for a build's start or a warm-up, after every waiting question.
    fn turn(&self) -> WorkerTurn<'_> {
        self.build_turn(&AtomicBool::new(false))
            .unwrap_or_else(|| self.hold_worker())
    }

    /// The worker for a build's batch, after every waiting question; `None` once `stop`
    /// is set while it waits, so a stopped job never waits behind a question.
    fn build_turn(&self, stop: &AtomicBool) -> Option<WorkerTurn<'_>> {
        #[cfg(test)]
        self.builds_waiting.fetch_add(1, Ordering::SeqCst);
        let slot = turn_wait::wait_until(|| {
            if stop.load(Ordering::SeqCst) {
                return Some(None);
            }
            if self.questions_waiting.load(Ordering::SeqCst) != 0 {
                return None;
            }
            let slot = free_slot(&self.worker)?;
            // A question that came while the lock was taken still goes first.
            (self.questions_waiting.load(Ordering::SeqCst) == 0).then_some(Some(slot))
        })
        .map(WorkerTurn::new);
        #[cfg(test)]
        self.builds_waiting.fetch_sub(1, Ordering::SeqCst);
        #[cfg(test)]
        if slot.is_some() {
            lock(&self.turns).push(false);
        }
        slot
    }

    fn is_current(&self, generation: u64) -> bool {
        let now = self.state.load(Ordering::SeqCst);
        now >> 2 == generation && now & 3 != NOT_RUNNING
    }

    fn end(&self, slot: &mut Option<Connection>) {
        if let Some(connection) = slot.take() {
            let generation = connection.generation;
            connection.end(self.limits);
            mark_ended(&self.state, generation);
        }
    }

    fn kill(&self, slot: &mut Option<Connection>) {
        if let Some(connection) = slot.take() {
            let generation = connection.generation;
            connection.kill();
            mark_ended(&self.state, generation);
        }
    }

    fn apply_pending(&self, slot: &mut Option<Connection>) {
        if self.release_pending.load(Ordering::SeqCst) && self.sessions.load(Ordering::SeqCst) == 0
        {
            self.end(slot);
            self.release_pending.store(false, Ordering::SeqCst);
        }
    }

    /// The loaded worker, started first when none runs or the last one ended; its
    /// start and load wait no longer than `limits` allow.
    fn connected<'s>(
        &self,
        slot: &'s mut Option<Connection>,
        limits: Limits,
    ) -> Result<&'s mut Connection, EmbedError> {
        if slot
            .as_ref()
            .is_some_and(|connection| !self.is_current(connection.generation))
        {
            self.end(slot);
        }
        if slot.is_none() {
            if self.precheck && !self.store.is_ready() {
                return Err(EmbedError::ModelNotReady);
            }
            let generation = self.generation.fetch_add(1, Ordering::SeqCst) + 1;
            self.state
                .store(word(generation, STARTING), Ordering::SeqCst);
            let state = self.state.clone();
            let on_end = move || mark_ended(&state, generation);
            let opened = Connection::open(&*self.launch, limits, generation, on_end)
                .and_then(|connection| Self::load(connection, limits));
            match opened {
                Ok((connection, runtime)) => {
                    *slot = Some(connection);
                    *lock(&self.reported) = Some(runtime);
                    self.state.store(word(generation, LOADED), Ordering::SeqCst);
                    self.touch();
                }
                Err(error) => {
                    mark_ended(&self.state, generation);
                    return Err(error);
                }
            }
        }
        slot.as_mut().ok_or(EmbedError::WorkerExited)
    }

    /// Loads the model in a fresh worker; a worker that does not load in time is
    /// killed, one that refuses is asked to exit.
    fn load(
        mut connection: Connection,
        limits: Limits,
    ) -> Result<(Connection, ModelRuntime), EmbedError> {
        let answer = connection.ask(|id| Request::Load { id }, limits.load);
        let runtime = match answer {
            Ok(Answer::Reply(Reply::Loaded {
                device,
                dtype,
                memory_bytes,
                ..
            })) => infer::reported_runtime(&device, &dtype, memory_bytes)
                .ok_or(EmbedError::ResponseInvalid("runtime")),
            Ok(Answer::Reply(Reply::Failed { code, detail, .. })) => {
                Err(from_worker(&code, &detail))
            }
            Ok(_) => Err(EmbedError::ResponseInvalid("answer")),
            Err(error) => Err(error),
        };
        match runtime {
            Ok(runtime) => Ok((connection, runtime)),
            Err(EmbedError::TimedOut) => {
                connection.kill();
                Err(EmbedError::TimedOut)
            }
            Err(error) => {
                connection.end(limits);
                Err(error)
            }
        }
    }

    /// One batch through the worker, checked before it returns; `Cancelled` once
    /// `stop` is set, while it waits for the worker as well as while it computes.
    fn embed(&self, texts: &[&str], stop: &AtomicBool) -> Result<Vec<Vec<f32>>, EmbedError> {
        let Some(mut slot) = self.build_turn(stop) else {
            return Err(EmbedError::Cancelled);
        };
        let embedded = self.embed_in(&mut slot, texts, false, stop, self.limits);
        self.touch();
        self.apply_pending(&mut slot);
        embedded
    }

    fn embed_in(
        &self,
        slot: &mut Option<Connection>,
        texts: &[&str],
        question: bool,
        stop: &AtomicBool,
        limits: Limits,
    ) -> Result<Vec<Vec<f32>>, EmbedError> {
        if stop.load(Ordering::Relaxed) {
            return Err(EmbedError::Cancelled);
        }
        let connection = self.connected(slot, limits)?;
        let id = connection.next_id();
        let request = Request::Embed {
            id,
            texts: texts.iter().map(|text| (*text).to_string()).collect(),
            question,
        };
        let answer = match connection.send(&request) {
            Ok(()) => connection.wait(id, stop, limits),
            Err(error) => Err(Wait::Failed(error)),
        };
        let result = match answer {
            Ok(Answer::Vectors { vectors, .. }) => checked(vectors, texts.len(), self.dimensions),
            Ok(Answer::Reply(Reply::Failed { code, detail, .. })) => {
                return Err(from_worker(&code, &detail));
            }
            Ok(_) => Err(EmbedError::ResponseInvalid("answer")),
            Err(Wait::Stopped) => return Err(EmbedError::Cancelled),
            Err(Wait::StoppedUnanswered) => Err(EmbedError::Cancelled),
            Err(Wait::Failed(error)) => Err(error),
        };
        if result.is_err() {
            self.kill(slot);
        }
        result
    }

    /// Ends the worker and deletes the model's files in one turn, so no question
    /// starts a worker that maps the weights between the two (Windows would refuse
    /// to remove a mapped file). Refused while a build is open.
    pub(crate) fn delete_model(&self) -> Result<(), EmbedError> {
        let mut slot = self.hold_worker();
        if self.sessions.load(Ordering::SeqCst) > 0 {
            return Err(EmbedError::ModelBusy);
        }
        self.end(&mut slot);
        self.release_pending.store(false, Ordering::SeqCst);
        let deleted = self.store.delete();
        drop(slot);
        deleted
    }
}

impl Drop for BuiltinModel {
    fn drop(&mut self) {
        let mut slot = self.hold_worker();
        self.end(&mut slot);
    }
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

/// An open build; while one is open a release waits for it.
struct Session<'m>(&'m BuiltinModel);

impl<'m> Session<'m> {
    fn open(model: &'m BuiltinModel) -> Self {
        model.sessions.fetch_add(1, Ordering::SeqCst);
        Self(model)
    }
}

impl Drop for Session<'_> {
    fn drop(&mut self) {
        let model = self.0;
        if model.sessions.fetch_sub(1, Ordering::SeqCst) == 1
            && model.release_pending.load(Ordering::SeqCst)
        {
            let mut slot = model.hold_worker();
            model.apply_pending(&mut slot);
        }
    }
}

/// Nothing the built-in model is given leaves the app's own processes, so it writes
/// no audit line: the log records what leaves Atlas, and a line per question would
/// itself be a cost in the person's folder.
impl Embedder for BuiltinModel {
    fn model(&self) -> &str {
        MODEL_NAME
    }

    fn start_build<'a>(
        &'a self,
        _vault_dir: &Path,
        _plan: BuildPlan,
    ) -> Result<Box<dyn EmbedSession + 'a>, EmbedError> {
        let session = Session::open(self);
        {
            let mut slot = self.turn();
            self.connected(&mut slot, self.limits)?;
        }
        Ok(Box::new(BuiltinRun {
            model: self,
            session: Some(session),
        }))
    }

    /// The question's vector within `Limits::question`, the wait for the worker, its
    /// start and its load included. A worker that does not answer in time is killed
    /// and collected, so the next question starts a fresh one.
    fn embed_query(&self, _vault_dir: &Path, question: &str) -> Result<Vec<f32>, EmbedError> {
        check_passages(&[question])?;
        let deadline = Instant::now() + self.limits.question;
        let Some(mut slot) = self.question_turn(deadline) else {
            return Err(EmbedError::TimedOut);
        };
        let left = deadline.saturating_duration_since(Instant::now());
        let limits = self.limits.within(left);
        let embedded = self.embed_in(
            &mut slot,
            &[question],
            true,
            &AtomicBool::new(false),
            limits,
        );
        self.touch();
        self.apply_pending(&mut slot);
        drop(slot);
        embedded?.pop().ok_or(EmbedError::ResponseInvalid("count"))
    }
}

/// One open build: the same caps on a batch as the loopback run.
struct BuiltinRun<'m> {
    model: &'m BuiltinModel,
    session: Option<Session<'m>>,
}

impl EmbedSession for BuiltinRun<'_> {
    fn embed_batch(&mut self, passages: &[&str]) -> Result<Vec<Vec<f32>>, EmbedError> {
        self.embed_batch_until(passages, &AtomicBool::new(false))
    }

    /// A stop is honoured within about a second: the worker gives the batch up at
    /// its next group, or is killed.
    fn embed_batch_until(
        &mut self,
        passages: &[&str],
        stop: &AtomicBool,
    ) -> Result<Vec<Vec<f32>>, EmbedError> {
        check_passages(passages)?;
        if passages.len() > MAX_BATCH_PASSAGES
            || passages.iter().map(|p| p.len()).sum::<usize>() > MAX_BATCH_BYTES
        {
            return Err(EmbedError::BatchTooLarge);
        }
        if self.session.is_none() {
            return Err(EmbedError::ModelNotReady);
        }
        self.model.embed(passages, stop)
    }

    fn finish(mut self: Box<Self>, _ended: RunEnd) -> Result<(), EmbedError> {
        self.session = None;
        Ok(())
    }
}
