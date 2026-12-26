//! Keeps what the turns of one conversation change in a vault, as an agent program tells of them: a copy
//! before the first write, and a group of files after each span in which something wrote.

use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use agent_undo::{AgentWindow, BeforeIt, CallSpan, UndoStore};
pub use agent_undo::{CallWrites, Leaves, TextThere, text_there};
use granted_vault::begin_turn;

mod calls;
#[cfg(test)]
mod tests;

pub use calls::AskedOf;
use calls::Calls;

/// A folder that takes longer to read is not read before each write as well.
const SLOW_SCAN: Duration = Duration::from_secs(1);

/// Another conversation keeps the changes of the folder now.
pub const OPEN_ELSEWHERE: &str = "turn-open-elsewhere";

pub struct TurnKeeper {
    root_path: String,
    conversation: String,
    open: Option<OpenTurn>,
    calls: Calls,
}

/// Its calls are told apart: what the one press gives back is what one that ended can have written while it
/// ran for certain.
struct OpenTurn {
    store: UndoStore,
    id: String,
    /// Those that ended since the last scan.
    ended: Vec<CallSpan>,
    /// The last scan failed, so what it missed may belong to its group.
    is_behind: bool,
    /// When the last group was closed. A call that began before wrote partly into it.
    closed_ms: Option<i64>,
    last_scan: Duration,
}

fn milliseconds(at: SystemTime) -> i64 {
    let since = at.duration_since(UNIX_EPOCH).unwrap_or_default();
    i64::try_from(since.as_millis()).unwrap_or(i64::MAX)
}

fn now_ms() -> i64 {
    milliseconds(SystemTime::now())
}

impl TurnKeeper {
    pub const fn new(root_path: String, conversation: String) -> Self {
        Self {
            root_path,
            conversation,
            open: None,
            calls: Calls::new(),
        }
    }

    /// The name of the turn, or the code of why nothing of it is kept. `still_running` began in the turn
    /// before and goes on in this one.
    pub fn begin(&mut self, still_running: &[String]) -> Result<String, String> {
        self.end();
        self.calls.keep_only(still_running);
        let (store, begun) = begin_turn(&self.root_path, &self.conversation, false)?;
        let told = store.follow_calls(&self.conversation, &begun.turn_id);
        self.open = Some(OpenTurn {
            store,
            id: begun.turn_id.clone(),
            ended: Vec::new(),
            is_behind: false,
            closed_ms: None,
            last_scan: Duration::from_millis(begun.elapsed_ms),
        });
        if let Err(error) = told {
            self.end();
            return Err(error.to_string());
        }
        Ok(begun.turn_id)
    }

    /// `call` still waits, so what stands changed is not its own.
    pub fn before_a_write(&mut self, call: &str, writes: CallWrites) {
        let before_it = self.read_the_folder();
        self.calls.began(call, now_ms(), writes, before_it);
    }

    pub fn writes_since(&mut self, call: &str, writes: CallWrites, since: SystemTime) {
        let at_ms = milliseconds(since);
        let before_it = BeforeIt::FolderWasNotRead;
        self.calls.began(call, at_ms, writes, before_it);
    }

    /// The person is asked, and the call waits.
    pub fn is_asked(&mut self, question: &str, of: AskedOf) {
        self.calls.is_asked(question, of);
    }

    /// What waited for the person goes on now.
    pub fn before_it_is_let_go(&mut self, question: &str) {
        if self.calls.waits(question) {
            let before_it = self.read_the_folder();
            self.calls.is_let_go(question, now_ms(), before_it);
        }
    }

    /// The same where nobody could wait for it.
    pub fn is_let_go_since(&mut self, question: &str, since: SystemTime) {
        let before_it = BeforeIt::FolderWasNotRead;
        self.calls
            .is_let_go(question, milliseconds(since), before_it);
    }

    pub fn is_refused(&mut self, question: &str) {
        self.calls.is_refused(question);
    }

    /// Claude Code or Atlas says so.
    pub fn never_ran(&mut self, call: &str) {
        self.calls.never_ran(call);
    }

    /// `at` is when its end was reported, which may be heard late.
    pub fn ended(&mut self, call: &str, at: SystemTime) {
        let Some(open) = &mut self.open else {
            return;
        };
        let Some(span) = self.calls.ended(call, milliseconds(at)) else {
            return;
        };
        let is_read_at_once = self.calls.none_may_run() || open.last_scan <= SLOW_SCAN;
        open.ended.push(span);
        if is_read_at_once {
            open.close_group(&self.conversation, &self.calls);
        }
    }

    /// Whatever nothing told an end of is asked about from then on.
    pub fn end(&mut self) {
        let Some(mut open) = self.open.take() else {
            return;
        };
        self.calls.forget_what_never_ran();
        let joins = open.joins_the_last();
        let window = open.take_window(&self.calls);
        let ended = open
            .store
            .end_turn(&self.conversation, &open.id, joins, window);
        if let Err(error) = ended {
            log::warn!("an agent's turn was not recorded whole for its undo: {error}");
        }
    }

    fn read_the_folder(&mut self) -> BeforeIt {
        match &mut self.open {
            Some(open) if open.last_scan <= SLOW_SCAN => {
                open.close_group(&self.conversation, &self.calls)
            }
            _ => BeforeIt::FolderWasNotRead,
        }
    }
}

impl Drop for TurnKeeper {
    fn drop(&mut self) {
        self.end();
    }
}

impl OpenTurn {
    fn take_window(&mut self, calls: &Calls) -> AgentWindow {
        let mut spans = std::mem::take(&mut self.ended);
        spans.extend(calls.open_spans());
        AgentWindow::Calls(spans)
    }

    /// Calls at once are one group.
    fn joins_the_last(&self) -> bool {
        let is_earlier = |call: &CallSpan| Some(call.from_ms) <= self.closed_ms;
        self.is_behind || self.ended.iter().any(is_earlier)
    }

    fn close_group(&mut self, conversation: &str, calls: &Calls) -> BeforeIt {
        let joins = self.joins_the_last();
        // What a scan misses is on the disk still, and the store keeps the window for the next one.
        let window = self.take_window(calls);
        let began = Instant::now();
        let closed = self
            .store
            .close_group(conversation, &self.id, joins, window);
        self.last_scan = began.elapsed();
        self.is_behind = closed.is_err();
        let Ok(files) = closed else {
            return BeforeIt::FolderWasNotRead;
        };
        if files > 0 {
            self.closed_ms = Some(now_ms());
        }
        BeforeIt::FolderWasRead
    }
}
