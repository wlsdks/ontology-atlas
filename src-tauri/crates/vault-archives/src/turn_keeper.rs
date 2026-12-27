//! Keeps what the turns of one conversation change in a vault, as an agent program tells of them: a copy
//! before the first write, and a look at the folder after each call that may have written.

use std::time::{Duration, Instant};

use agent_undo::{AgentWindow, Replaced, ToldTurn, UndoStore};
pub use agent_undo::{BeforeIs, CallMay, LeftRunning, TextThere, text_there};
use granted_vault::begin_turn;

#[cfg(test)]
mod listed_tests;
#[cfg(test)]
mod other_files_tests;
mod receipts;
#[cfg(test)]
mod story_tests;
#[cfg(test)]
mod tests;

pub use receipts::{RECEIPTS_VARIABLE, Receipt, Receipts, ReceiptsFile};

/// A folder that takes longer to read is not read before each write as well.
#[cfg(not(test))]
const SLOW_SCAN: Duration = Duration::from_secs(1);
/// A test says itself which folder is slow.
#[cfg(test)]
const SLOW_SCAN: Duration = Duration::from_hours(1);

/// Another conversation keeps the changes of the folder now.
pub const OPEN_ELSEWHERE: &str = "turn-open-elsewhere";

/// What a tool did to a file it was given.
pub struct Rewrote<'a> {
    /// Below the folder.
    pub path: &'a str,
    /// `None` where there was no file.
    pub before: Option<&'a [u8]>,
    pub before_is: BeforeIs,
    pub after: Option<&'a [u8]>,
}

pub struct TurnKeeper {
    root_path: String,
    conversation: String,
    open: Option<OpenTurn>,
    told: ToldTurn,
    withholds: Withholds,
}

/// Whether a file, by its path below the folder, is never copied.
pub type Withholds = fn(&str) -> bool;

struct OpenTurn {
    store: UndoStore,
    id: String,
    last_scan: Duration,
}

impl TurnKeeper {
    pub fn new(root_path: String, conversation: String, withholds: Withholds) -> Self {
        Self {
            root_path,
            conversation,
            open: None,
            told: ToldTurn::default(),
            withholds,
        }
    }

    /// The name of the turn, or the code of why nothing of it is kept. `still_running` began in the turn
    /// before and goes on in this one.
    pub fn begin(
        &mut self,
        still_running: &[String],
        left_running: LeftRunning,
    ) -> Result<String, String> {
        self.end();
        self.told = self.told.left_to_the_next(still_running, left_running);
        let (store, begun) = begin_turn(&self.root_path, &self.conversation, false)?;
        let told = store.follow_calls(&self.conversation, &begun.turn_id);
        self.open = Some(OpenTurn {
            store,
            id: begun.turn_id.clone(),
            last_scan: Duration::from_millis(begun.elapsed_ms),
        });
        if let Err(error) = told {
            self.end();
            return Err(error.to_string());
        }
        self.copy_before(&self.told.files_still_written(), self.withholds);
        Ok(begun.turn_id)
    }

    /// `call` still waits, so what stands changed is not its own.
    pub fn before_a_write(&mut self, call: &str, may: CallMay) {
        self.look_if_it_is_quick();
        if let CallMay::ChangeFiles { paths } = &may {
            self.copy_before(paths, self.withholds);
        }
        self.told.may_begin(call, may);
    }

    pub fn may_have_written(&mut self, call: &str, may: CallMay) {
        // It may have written already, so what stands proves nothing and is only watched.
        if let CallMay::ChangeFiles { paths } = &may {
            self.copy_before(paths, |_| true);
        }
        self.told.may_have_begun(call, may);
    }

    fn copy_before(&self, paths: &[String], withholds: Withholds) {
        let Some(open) = &self.open else {
            return;
        };
        let store = &open.store;
        let copied = store.copy_before_a_write(&self.conversation, &open.id, paths, withholds);
        if let Err(error) = copied {
            log::warn!("a file has no copy from before an agent's write: {error}");
        }
    }

    /// The agent's program or Atlas says so.
    pub fn never_ran(&mut self, call: &str) {
        self.told.never_ran(call);
    }

    /// `receipts` came since the last call that ended, whichever of them left them.
    pub fn ended<'a>(
        &mut self,
        call: &str,
        rewrote: impl IntoIterator<Item = &'a Rewrote<'a>>,
        receipts: Receipts,
    ) {
        let rewrote = rewrote.into_iter();
        let rewrote: Vec<_> = rewrote.filter_map(|one| self.kept(one)).collect();
        self.has_receipts(receipts);
        self.told.ended(call, rewrote);
        self.look_if_it_is_quick();
    }

    /// They may come behind the last call that ended, or of one whose end nobody told of.
    pub fn has_receipts(&mut self, receipts: Receipts) {
        let written = receipts.written.into_iter().map(|receipt| Replaced {
            path: receipt.path,
            before: receipt.before,
            before_is: BeforeIs::AsItStood,
            after: receipt.after,
        });
        self.told.receipts(written, receipts.finished_calls);
    }

    pub fn ended_unheard(&mut self) {
        self.told.missed_something();
    }

    /// What nothing proved by then is asked about.
    pub fn end(&mut self) {
        let Some(open) = self.open.take() else {
            return;
        };
        let told = AgentWindow::Told(self.told.clone());
        let ended = open
            .store
            .end_turn(&self.conversation, &open.id, false, told);
        if let Err(error) = ended {
            log::warn!("an agent's turn was not recorded whole for its undo: {error}");
        }
    }

    /// The person may have written what the tool replaced since the last look, so it has a copy of its own.
    /// `None` for a file that no undo reaches, one with secrets among them: no copy of it is made.
    fn kept(&self, rewrote: &Rewrote<'_>) -> Option<Replaced> {
        let store = &self.open.as_ref()?.store;
        if !store.reaches(rewrote.path) {
            return None;
        }
        let kept = |text: Option<&[u8]>| text.map(|text| store.keep_copy(text)).transpose();
        Some(Replaced {
            path: rewrote.path.to_owned(),
            before: kept(rewrote.before).ok()?,
            before_is: rewrote.before_is,
            after: kept(rewrote.after).ok()?,
        })
    }

    fn look_if_it_is_quick(&mut self) {
        let Some(open) = &mut self.open else {
            return;
        };
        if open.last_scan > SLOW_SCAN {
            return;
        }
        let began = Instant::now();
        let told = AgentWindow::Told(self.told.clone());
        let looked = open
            .store
            .close_group(&self.conversation, &open.id, false, told);
        open.last_scan = began.elapsed();
        // What a look missed is on the disk still, and the store keeps what was told of it for the next one.
        self.told.is_looked_at();
        if let Err(error) = looked {
            log::warn!("what an agent changed is looked for again later: {error}");
        }
    }
}

impl Drop for TurnKeeper {
    fn drop(&mut self) {
        self.end();
    }
}
