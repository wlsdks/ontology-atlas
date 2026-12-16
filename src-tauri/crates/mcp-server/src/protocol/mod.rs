//! The protocol: newline-delimited JSON-RPC over standard input and output, one session.
//!
//! The JavaScript server reads and answers on one thread, and a tool runs to its end before the next
//! message is looked at, except where it waits (the consent question). This session keeps that
//! order and that freedom. A reader thread never stops receiving, so a `notifications/cancelled`
//! takes effect at once; requests are answered one at a time in arrival order by a worker; a call
//! that must wait for a person hands its place to another worker ([`Session::wait_off_queue`]) so a
//! read is answered meanwhile.
//!
//! A cancelled request is not abandoned: its handler still runs, as the SDK's does, because the
//! cancellation reaches a handler only through a flag it may read, and only the answer is dropped.
//! A cancellation takes effect when the JavaScript server's one thread would have read it in time
//! ([`Cancellation`]): before the handler starts or while its call waits, not while it runs.
//! A handler that panics is caught where the call is dispatched ([`crate::dispatch`]), and anything
//! that panics outside a handler is caught here, so one bad request is one error answer and the
//! session goes on.

mod cancellation;
mod capabilities;
mod id;
mod message;
mod methods;
mod params;
mod reply;
mod server_requests;
mod surrogates;

use std::collections::{HashMap, VecDeque};
use std::io::{Read, Write};
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError};

pub use cancellation::Cancellation;
pub use capabilities::ClientCapabilities;
pub use id::Id;
pub use message::{ClientReply, Params, Request};
pub use methods::SUPPORTED_PROTOCOL_VERSIONS;
pub use reply::{Answer, RpcError};
pub use server_requests::{ClientAnswer, MAX_OPEN_REQUESTS, ServerRequestWait};

use message::{Inbound, read_line};
use methods::handle_request;
use reply::write_reply;

use vault_document::DocumentCache;

use crate::audit::AuditLog;
use crate::runtime::Config;
use crate::tools::KeptGraph;

/// The stack of a worker. A handler keeps its nesting in the heap, so this only has to hold what a
/// handler's own calls need, and the same size on every platform: a thread starts with 2 MiB on
/// Linux and macOS and 1 MiB on Windows.
const WORKER_STACK_BYTES: usize = 8 * 1024 * 1024;
/// The SDK's `STDIO_DEFAULT_MAX_BUFFER_SIZE`: more unread bytes than this end the session.
const MAX_BUFFER_BYTES: usize = 10 * 1024 * 1024;
const READ_CHUNK_BYTES: usize = 64 * 1024;

struct Job {
    request: Request,
    cancelled: Arc<Cancellation>,
}

#[derive(Default)]
struct State {
    queue: VecDeque<Job>,
    closed: bool,
    /// Standard output failed: the queue is dropped instead of answered.
    broken: bool,
    /// Worker threads alive.
    running: usize,
    /// Worker threads that may be alive: one, plus one for each call waiting off the queue.
    allowed: usize,
    /// The cancellation of each request being answered, by id; a later request with the same id
    /// replaces it, as the SDK's abort controllers do.
    in_flight: HashMap<Id, Arc<Cancellation>>,
    client_capabilities: ClientCapabilities,
    /// `clientInfo.name` of the latest valid `initialize`.
    client_name: String,
    /// Requests the server made and the client has not answered, by id; `Some` once it answered.
    server_requests: HashMap<Id, Option<ClientReply>>,
    /// The id of the next request the server makes; the SDK's count starts at 0.
    next_server_request: i64,
}

pub struct Session {
    config: Config,
    audit: AuditLog,
    /// What the reads have read of each vault file, kept while the file is as it was.
    documents: DocumentCache,
    /// The compiled graph of the documents as they were last read.
    graph: KeptGraph,
    /// The validation's checks of the documents and the repository as they were last read.
    checks: crate::tools::KeptChecks,
    /// Each wiki page's own check, as the page and the vault were last read.
    page_checks: crate::tools::KeptWikiChecks,
    /// Who names whom through relation keys, as the vault was last read, for `find_backlinks`.
    referrer_table: crate::tools::KeptForReads<vault_document::ReferrerTable>,
    /// The vault's names, as it was last read, for `get_concepts` and `find_backlinks`.
    vault_names: crate::tools::KeptForReads<vault_document::VaultNames>,
    /// What `list_concepts` counts of the whole vault, as it was last read.
    vault_counts: crate::tools::KeptForReads<crate::tools::VaultCounts>,
    /// The source lines served through `sourceReads` so far; the process is the session.
    source_reads: source_reads::SessionReads,
    /// The version of each file this session last gave a time for or wrote, for `expected_mtime`.
    served: crate::served_versions::ServedVersions,
    /// The surveys of the repositories asked about, kept until a repository changes.
    survey: repository_survey::SurveyCache,
    /// What the Git history said of the cited code and the summaries, kept until it changes.
    history: vault_validation::KeptHistory,
    /// Held by the one write in progress, from its approval to its audit line.
    write_lock: Mutex<()>,
    output: Mutex<Box<dyn Write + Send>>,
    state: Mutex<State>,
    wakeup: Condvar,
}

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    // A thread that panicked while holding the lock left plain data behind; the session goes on.
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

impl Session {
    pub fn new(config: Config, output: Box<dyn Write + Send>) -> Arc<Self> {
        Arc::new(Self {
            audit: AuditLog::new(config.vault_root.clone()),
            documents: DocumentCache::new(),
            graph: KeptGraph::new(),
            checks: crate::tools::KeptChecks::default(),
            page_checks: crate::tools::KeptWikiChecks::default(),
            referrer_table: crate::tools::KeptForReads::default(),
            vault_names: crate::tools::KeptForReads::default(),
            vault_counts: crate::tools::KeptForReads::default(),
            source_reads: source_reads::SessionReads::new(),
            served: crate::served_versions::ServedVersions::default(),
            survey: repository_survey::SurveyCache::default(),
            history: vault_validation::KeptHistory::default(),
            write_lock: Mutex::new(()),
            config,
            output: Mutex::new(output),
            state: Mutex::new(State::default()),
            wakeup: Condvar::new(),
        })
    }

    fn spawn_worker(self: &Arc<Self>) -> std::io::Result<()> {
        let session = Arc::clone(self);
        std::thread::Builder::new()
            .name("mcp-worker".to_string())
            .stack_size(WORKER_STACK_BYTES)
            .spawn(move || session.work_loop())
            .map(drop)
    }

    /// Reads requests from `input` until it ends or fails, answers each, and returns once the last
    /// answer is written. The reader thread is left behind if it is blocked on `input`.
    pub fn run(self: &Arc<Self>, input: impl Read + Send + 'static) {
        {
            let mut state = lock(&self.state);
            state.running = 1;
            state.allowed = 1;
        }
        let reader_session = Arc::clone(self);
        let reader = std::thread::Builder::new()
            .name("mcp-reader".to_string())
            .spawn(move || reader_session.read_loop(input));
        if reader.is_err() || self.spawn_worker().is_err() {
            self.close();
            lock(&self.state).running = 0;
            return;
        }
        let mut state = lock(&self.state);
        while state.running > 0 {
            state = self
                .wakeup
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
    }

    pub fn config(&self) -> &Config {
        &self.config
    }

    /// Waits for any write in progress to finish, then is the write in progress until dropped.
    pub(crate) fn lock_writes(&self) -> MutexGuard<'_, ()> {
        lock(&self.write_lock)
    }

    pub fn audit(&self) -> &AuditLog {
        &self.audit
    }

    pub fn documents(&self) -> &DocumentCache {
        &self.documents
    }

    pub fn graph(&self) -> &KeptGraph {
        &self.graph
    }

    pub fn kept_checks(&self) -> &crate::tools::KeptChecks {
        &self.checks
    }

    pub fn vault_counts(&self) -> &crate::tools::KeptForReads<crate::tools::VaultCounts> {
        &self.vault_counts
    }

    pub fn referrer_table(&self) -> &crate::tools::KeptForReads<vault_document::ReferrerTable> {
        &self.referrer_table
    }

    pub fn vault_names(&self) -> &crate::tools::KeptForReads<vault_document::VaultNames> {
        &self.vault_names
    }

    pub fn kept_page_checks(&self) -> &crate::tools::KeptWikiChecks {
        &self.page_checks
    }

    pub fn source_reads(&self) -> &source_reads::SessionReads {
        &self.source_reads
    }

    pub fn served(&self) -> &crate::served_versions::ServedVersions {
        &self.served
    }

    pub fn kept_history(&self) -> &vault_validation::KeptHistory {
        &self.history
    }

    pub fn survey_cache(&self) -> &repository_survey::SurveyCache {
        &self.survey
    }

    pub fn is_closed(&self) -> bool {
        lock(&self.state).closed
    }

    /// What the client announced in `initialize`; nothing until it has.
    pub fn client_capabilities(&self) -> ClientCapabilities {
        lock(&self.state).client_capabilities
    }

    /// The name the client gave itself in `initialize`; empty until it has.
    pub fn client_name(&self) -> String {
        lock(&self.state).client_name.clone()
    }

    fn set_client(&self, capabilities: ClientCapabilities, name: String) {
        let mut state = lock(&self.state);
        state.client_capabilities = capabilities;
        state.client_name = name;
    }

    fn close(&self) {
        lock(&self.state).closed = true;
        self.wakeup.notify_all();
    }

    /// Writes the answer to one request. A closed standard output ends the session; nothing panics.
    fn send(&self, id: &Id, outcome: &Result<Answer, RpcError>) {
        if write_reply(&mut **lock(&self.output), id, outcome).is_err() {
            self.stop_after_output_failure();
        }
    }

    /// Nobody reads the answers any more: stop starting work, finish what is running.
    fn stop_after_output_failure(&self) {
        {
            let mut state = lock(&self.state);
            state.closed = true;
            state.broken = true;
        }
        self.wakeup.notify_all();
    }

    /// Runs `wait` (a call that blocks until a person answers) without holding up the queue: a
    /// second worker takes the next request meanwhile. While it waits, the call's cancellation
    /// takes effect, and one that arrived while it ran does too.
    pub fn wait_off_queue<R>(self: &Arc<Self>, call: &Cancellation, wait: impl FnOnce() -> R) -> R {
        {
            let mut state = lock(&self.state);
            state.allowed += 1;
            state.running += 1;
            call.begin_wait();
        }
        let replaced = self.spawn_worker().is_ok();
        if !replaced {
            let mut state = lock(&self.state);
            state.allowed -= 1;
            state.running -= 1;
        }
        // Dropped when the wait ends, however it ends: a wait that panics gives the place back too.
        let _place = OffQueuePlace {
            session: self,
            call,
            replaced,
        };
        wait()
    }

    // The reader.

    fn read_loop(self: &Arc<Self>, mut input: impl Read) {
        let mut pending: Vec<u8> = Vec::new();
        // How much of `pending` is known to hold no line end, so each byte is looked at once.
        let mut searched = 0;
        let mut chunk = vec![0u8; READ_CHUNK_BYTES];
        loop {
            let count = match input.read(&mut chunk) {
                Ok(0) => break,
                Ok(count) => count,
                Err(error) if error.kind() == std::io::ErrorKind::Interrupted => continue,
                Err(_) => break,
            };
            if pending.len() + count > MAX_BUFFER_BYTES {
                break;
            }
            pending.extend_from_slice(chunk.get(..count).unwrap_or_default());
            self.deliver(take_messages(&mut pending, &mut searched));
        }
        self.close();
    }

    /// Hands one chunk's messages over together, so a cancellation in the same chunk as the request
    /// it names is seen before any worker starts that request.
    fn deliver(&self, messages: Vec<Inbound>) {
        let mut state = lock(&self.state);
        for message in messages {
            match message {
                Inbound::Cancel(id) => {
                    if let Some(call) = state.in_flight.get(&id) {
                        call.cancel();
                    }
                }
                Inbound::Answer { id, reply } => {
                    // An answer to a request nobody is waiting for, or a second answer, changes
                    // nothing, as in the SDK.
                    if let Some(slot @ None) = state.server_requests.get_mut(&id) {
                        *slot = Some(reply);
                    }
                }
                Inbound::Request(request) => {
                    let cancelled = Arc::new(Cancellation::default());
                    state
                        .in_flight
                        .insert(request.id.clone(), Arc::clone(&cancelled));
                    state.queue.push_back(Job { request, cancelled });
                }
            }
        }
        // The JavaScript server started the next request as soon as this chunk was read unless a
        // handler was running, so a cancellation in a later chunk finds it running even before a
        // worker here picks it up.
        if !state.in_flight.values().any(|call| call.is_running())
            && let Some(job) = state.queue.front()
        {
            job.cancelled.start();
        }
        drop(state);
        self.wakeup.notify_all();
    }

    // The workers.

    /// The next job, or `None` when this worker should end: the session is over and the queue is
    /// empty, or more workers are alive than are allowed.
    fn next_job(&self) -> Option<Job> {
        let mut state = lock(&self.state);
        loop {
            if state.broken {
                state.queue.clear();
            }
            if state.running > state.allowed {
                break;
            }
            if let Some(job) = state.queue.pop_front() {
                job.cancelled.start();
                return Some(job);
            }
            if state.closed {
                break;
            }
            state = self
                .wakeup
                .wait(state)
                .unwrap_or_else(PoisonError::into_inner);
        }
        state.running -= 1;
        drop(state);
        self.wakeup.notify_all();
        None
    }

    fn work_loop(self: &Arc<Self>) {
        while let Some(job) = self.next_job() {
            self.answer(&job);
            let mut state = lock(&self.state);
            if state
                .in_flight
                .get(&job.request.id)
                .is_some_and(|held| Arc::ptr_eq(held, &job.cancelled))
            {
                state.in_flight.remove(&job.request.id);
            }
        }
    }

    /// Runs one request and answers it, unless it was cancelled: a cancelled request gets no answer
    /// at all, though its handler has run.
    fn answer(self: &Arc<Self>, job: &Job) {
        let request = &job.request;
        let outcome = catch_unwind(AssertUnwindSafe(|| {
            handle_request(
                self,
                &request.method,
                request.params.as_ref(),
                &job.cancelled,
            )
        }))
        .unwrap_or(Err(RpcError::Unexpected));
        if job.cancelled.took_effect() {
            return;
        }
        self.send(&request.id, &outcome);
    }
}

/// The place a call waiting off the queue holds: while it lives, one more worker may run.
struct OffQueuePlace<'a> {
    session: &'a Session,
    call: &'a Cancellation,
    replaced: bool,
}

impl Drop for OffQueuePlace<'_> {
    fn drop(&mut self) {
        {
            let mut state = lock(&self.session.state);
            if self.replaced {
                state.allowed -= 1;
            }
            self.call.end_wait();
        }
        self.session.wakeup.notify_all();
    }
}

/// Every complete line in `pending`, read as a message; the lines are removed and a partial last
/// line stays. A line that is not JSON, or not a valid message, is dropped without an answer.
/// `searched` is how many bytes of `pending` an earlier call found to hold no line end; it is
/// updated, so a long line arriving in pieces is scanned once, not once per piece.
fn take_messages(pending: &mut Vec<u8>, searched: &mut usize) -> Vec<Inbound> {
    let mut messages = Vec::new();
    let mut start = 0;
    let mut from = *searched;
    loop {
        let rest = pending.get(from..).unwrap_or_default();
        let found = rest.iter().position(|byte| *byte == b'\n');
        #[cfg(test)]
        tests::BYTES_SEARCHED
            .with(|count| count.set(count.get() + found.map_or(rest.len(), |offset| offset + 1)));
        let Some(offset) = found else {
            break;
        };
        let end = from + offset;
        let mut line = pending.get(start..end).unwrap_or_default();
        if let Some(without_return) = line.strip_suffix(b"\r") {
            line = without_return;
        }
        if let Some(message) = read_line(&String::from_utf8_lossy(line)) {
            messages.push(message);
        }
        start = end + 1;
        from = start;
    }
    pending.drain(..start);
    *searched = pending.len();
    messages
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::runtime::Modes;
    use std::cell::Cell;
    use std::time::{Duration, Instant};

    thread_local! {
        /// Bytes `take_messages` looked through for a line end on this thread.
        pub(super) static BYTES_SEARCHED: Cell<usize> = const { Cell::new(0) };
    }

    const PING: &[u8] = b"{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\"}";

    #[test]
    fn lines_end_at_a_newline_with_or_without_a_carriage_return_and_a_partial_line_waits() {
        let mut pending = [PING, b"\r\nnot json\n", PING, b"\n", &PING[..20]].concat();
        let mut searched = 0;
        assert_eq!(take_messages(&mut pending, &mut searched).len(), 2);
        assert_eq!(pending, &PING[..20]);
        assert_eq!(searched, 20);
        pending.extend_from_slice(&PING[20..]);
        assert!(take_messages(&mut pending, &mut searched).is_empty());
        pending.extend_from_slice(b"\r\n");
        assert_eq!(take_messages(&mut pending, &mut searched).len(), 1);
        assert!(pending.is_empty());
    }

    #[test]
    fn a_long_line_arriving_in_small_pieces_is_scanned_once() {
        let mut pending = Vec::new();
        let mut searched = 0;
        let before = BYTES_SEARCHED.with(Cell::get);
        for _ in 0..512 {
            pending.extend_from_slice(&[b'x'; 1024]);
            assert!(take_messages(&mut pending, &mut searched).is_empty());
        }
        assert_eq!(searched, 512 * 1024);
        assert_eq!(
            BYTES_SEARCHED.with(Cell::get) - before,
            512 * 1024,
            "each byte is looked at once, not once per piece after it"
        );
    }

    fn session() -> Arc<Session> {
        let config = Config::at_vault(Modes::FULL, std::env::temp_dir());
        Session::new(config, Box::new(std::io::sink()))
    }

    fn messages(line: &str) -> Vec<Inbound> {
        let mut pending = format!("{line}\n").into_bytes();
        take_messages(&mut pending, &mut 0)
    }

    /// No worker runs in this session, so the call is still queued when its cancellation arrives:
    /// only the chunk it came in decides, as on the JavaScript server, not how soon a worker wakes.
    #[test]
    fn a_cancellation_after_its_request_s_chunk_is_held_however_late_a_worker_starts_it() {
        let apart = session();
        let call = r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"validate_vault","arguments":{}}}"#;
        let cancel =
            r#"{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":1}}"#;
        apart.deliver(messages(call));
        apart.deliver(messages(cancel));
        let state = lock(&apart.state);
        let job = state.queue.front().expect("the call is queued");
        assert!(
            !job.cancelled.took_effect(),
            "a later chunk's cancellation dropped the answer"
        );
        drop(state);

        let together = session();
        together.deliver(messages(call).into_iter().chain(messages(cancel)).collect());
        let state = lock(&together.state);
        assert!(state.queue.front().expect("queued").cancelled.took_effect());
    }

    #[test]
    fn a_wait_that_panics_gives_its_place_back() {
        let session = session();
        {
            let mut state = lock(&session.state);
            state.running = 1;
            state.allowed = 1;
        }
        let stopped = catch_unwind(AssertUnwindSafe(|| {
            session.wait_off_queue(&Cancellation::default(), || panic!("the wait stopped"));
        }));
        assert!(stopped.is_err());
        let started = Instant::now();
        loop {
            let (running, allowed) = {
                let state = lock(&session.state);
                (state.running, state.allowed)
            };
            if (running, allowed) == (1, 1) {
                break;
            }
            assert!(
                started.elapsed() < Duration::from_secs(5),
                "running {running}, allowed {allowed}"
            );
            std::thread::sleep(Duration::from_millis(5));
        }
        session.close();
    }
}
