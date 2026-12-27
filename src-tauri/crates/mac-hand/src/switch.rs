//! Whether agents may use the apps of this Mac at all. Off is one file: while it stands there no call of an
//! agent reaches the helper, in this run and after a restart. Nothing an agent can call removes it; a press
//! of the person does.

use std::io;
use std::path::{Path, PathBuf};
use std::time::Duration;

use confined_files::fault_points::{Operation, perform, perform_read};
use confined_files::{FolderFlush, write_file_durably};
use hand_rules::names::BundleId;
use hand_rules::wire::{AskOf, ToldOf};
use turn_door::ConversationKey;

use crate::Desk;
use crate::at_work::Work;
use crate::atlas_hand::{Asked, Life, NoAnswer, answered};
use crate::board::Board;
use crate::operations::HandStateItem;
use crate::run::Run;
use crate::state::{HandSwitch, StoppedWork};

/// Beside the record. It says all it has to by being there.
const FILE: &str = "turned-off";

pub(crate) fn file_in(folder: &Path) -> PathBuf {
    folder.join(FILE)
}

/// The person waits for a stop, and a helper that does not answer it is ended.
const ANSWERS_A_STOP: Duration = Duration::from_secs(2);

/// Who wants something of the helper.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Asker {
    /// Nothing goes out for it while the switch is off.
    Agent,
    /// Who sees to macOS's permission or picks an app, on or off.
    Person,
}

#[derive(Debug)]
pub(crate) struct Switch {
    told: HandSwitch,
    /// How often it was turned, so that a press can tell whether another came after it.
    turned: u64,
}

/// Why it is still off.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum StillOff {
    NotKept,
    /// The person turned it off while it was being turned on.
    TurnedOffAgain,
}

/// An act that is written down, and of which nobody has told yet what became.
pub(crate) struct OnItsWay {
    /// The number the helper was asked with; none for the opening of an app.
    asked: Option<u64>,
    work: StoppedWork,
    pub(crate) part: String,
}

/// The helper does one act after the other, so of several the one it was asked for first is out. An app is
/// opened beside them.
fn in_turn(asked: Option<u64>) -> u64 {
    asked.unwrap_or(u64::MAX)
}

/// The act that went out, as the helper says of a stop. Without its word each one may have, and so may what
/// Atlas does itself.
pub(crate) fn went_out(on_its_way: Vec<OnItsWay>, word: Option<&ToldOf>) -> Option<OnItsWay> {
    let may_have_gone = |act: &OnItsWay| match (word, act.asked) {
        (Some(ToldOf::Stopped { sent }), Some(asked)) => *sent == Some(asked),
        _ => true,
    };
    let gone = on_its_way.into_iter().filter(may_have_gone);
    gone.min_by_key(|act| in_turn(act.asked))
}

impl Switch {
    /// As it was left. What cannot be told of the file counts as off.
    pub(crate) fn as_left(folder: Option<&Path>) -> Self {
        let is_on = !folder.is_some_and(counts_as_off);
        Self {
            told: HandSwitch {
                is_on,
                is_kept: Some(true),
                stopped: None,
            },
            turned: 0,
        }
    }

    pub(crate) const fn is_on(&self) -> bool {
        self.told.is_on
    }

    pub(crate) const fn turned(&self) -> u64 {
        self.turned
    }

    pub(crate) fn told(&self) -> HandSwitch {
        self.told.clone()
    }
}

fn counts_as_off(folder: &Path) -> bool {
    let file = file_in(folder);
    let found = perform_read(&file, || std::fs::symlink_metadata(&file));
    !found.is_err_and(|error| error.kind() == io::ErrorKind::NotFound)
}

fn keeps_off(folder: Option<&Path>) -> io::Result<()> {
    let folder = folder.ok_or(io::ErrorKind::NotFound)?;
    // As it stands, also one of a newer Atlas. Where that cannot be told, it is written.
    let file = file_in(folder);
    if perform_read(&file, || std::fs::symlink_metadata(&file)).is_ok() {
        return Ok(());
    }
    perform(Operation::MakeFolder, folder, || {
        std::fs::create_dir_all(folder)
    })?;
    match write_file_durably(&file, b"off\n")? {
        FolderFlush::Done | FolderFlush::NotOffered => Ok(()),
        FolderFlush::Failed(error) => Err(error),
    }
}

/// A power loss right after it may bring the file back, which is the safe side.
fn keeps_on(folder: Option<&Path>) -> io::Result<()> {
    let file = file_in(folder.ok_or(io::ErrorKind::NotFound)?);
    match perform(Operation::Remove, &file, || std::fs::remove_file(&file)) {
        Err(error) if error.kind() == io::ErrorKind::NotFound => Ok(()),
        removed => removed,
    }
}

impl Board {
    fn tell_switch(&self) {
        let switch = self.switch.told();
        self.tell(HandStateItem::Switched { switch });
    }

    /// Lets no further act of these conversations start and closes what they ask. What it answers was on its
    /// way before.
    pub(crate) fn halts(&mut self, which: &[ConversationKey]) -> Vec<OnItsWay> {
        self.close_asks(|ask| which.contains(&ask.of));
        let (mut on_its_way, mut stopped) = (Vec::new(), Vec::new());
        let works = self.works.all_mut();
        for work in works.filter(|work| which.contains(&work.of)) {
            if work.is_turn_open {
                work.is_stopped = true;
                stopped.push((work.of, work.app.copy.id.clone()));
            }
            if let Some(part) = work.run.as_mut().and_then(Run::is_stopped) {
                on_its_way.push(OnItsWay {
                    asked: work.sent.map(|(_, id)| id),
                    work: StoppedWork::from(&*work),
                    part,
                });
            }
        }
        for of in which {
            self.waits_no_more(*of, |_| true);
        }
        for (of, app) in &stopped {
            self.tell_work(*of, app);
        }
        on_its_way
    }

    /// The act that is out, else the conversation that has done one last and still has its app.
    fn acted_last(&self) -> Option<StoppedWork> {
        let is_out = |work: &&Work| work.run.as_ref().is_some_and(Run::is_out);
        let has_acted = |work: &&Work| work.run.as_ref().is_some_and(|run| !run.steps.is_empty());
        let out = self.works.all().filter(is_out);
        let out = out.min_by_key(|work| in_turn(work.sent.map(|(_, id)| id)));
        let acted = self.works.all().filter(has_acted);
        out.or_else(|| acted.max_by_key(|work| work.last_act_ms))
            .map(StoppedWork::from)
    }

    fn names_as_stopped(&mut self, stopped: Option<StoppedWork>) {
        if self.switch.told.stopped != stopped {
            self.switch.told.stopped = stopped;
            self.tell_switch();
        }
    }

    /// The helper kept back the act of this work, so it is not what the person finds done.
    pub(crate) fn was_kept_back(&mut self, of: ConversationKey, app: &BundleId) {
        let kept_back = self.works.of(of, app).map(StoppedWork::from);
        if !self.switch.is_on() && kept_back.is_some() && self.switch.told.stopped == kept_back {
            let stopped = self.acted_last();
            self.names_as_stopped(stopped);
        }
    }
}

impl Desk {
    /// Sends `what` unless the switch is off for `by`. Under the lock that turns it off, so nothing that was
    /// let through before goes out after.
    pub(crate) fn sends_for(
        &self,
        by: Asker,
        to: Life,
        what: AskOf,
    ) -> Result<Option<Asked>, NoAnswer> {
        let board = self.board();
        if by == Asker::Agent && !board.switch.is_on() {
            return Err(NoAnswer::TurnedOff);
        }
        Ok(self.hand().send(to, what))
    }

    /// The helper starts none of the acts it was asked for before. One that went out cannot be called back.
    /// `None` without its word.
    pub(crate) fn stops_the_helper(&self) -> Option<ToldOf> {
        let life = self.hand().living()?;
        let asked = self.hand().send(life, AskOf::Stop {})?;
        answered(self.hand(), life, &asked, ANSWERS_A_STOP).ok()
    }

    /// It holds from the first line on, whatever the helper and the disk do then.
    pub(crate) fn turns_off(&self) {
        let (turned, on_its_way) = {
            let mut board = self.board();
            if board.switch.is_on() {
                board.switch.told = HandSwitch {
                    is_on: false,
                    is_kept: None,
                    stopped: board.acted_last(),
                };
            }
            board.switch.told.is_kept = None;
            board.switch.turned += 1;
            let works = board.works.all().map(|work| (work.of, work.name()));
            let works: Vec<_> = works.collect();
            for (of, app) in &works {
                board.talk(*of).stop(app.clone());
            }
            let which: Vec<_> = works.into_iter().map(|(of, _)| of).collect();
            let on_its_way = board.halts(&which);
            board.tell_switch();
            self.has_changed();
            (board.switch.turned, on_its_way)
        };
        let gone = went_out(on_its_way, self.stops_the_helper().as_ref());
        {
            let mut board = self.board();
            if board.switch.turned == turned
                && let Some(act) = gone
            {
                board.names_as_stopped(Some(act.work));
            }
            self.lets_the_helper_go(&board);
        }
        let _one = self.switching();
        // A press that came after this one has kept its own.
        if self.board().switch.turned == turned {
            let kept = keeps_off(self.parts().records.as_deref());
            let mut board = self.board();
            if let Err(error) = &kept {
                log::warn!("that the hand is off is not kept: {error}");
            }
            let is_kept = Some(kept.is_ok());
            if board.switch.told.is_kept != is_kept {
                board.switch.told.is_kept = is_kept;
                board.tell_switch();
            }
        }
    }

    /// `turned` is how often it was turned as the person pressed: one who has turned it off since is not
    /// overruled, and what keeps that is left where it is.
    pub(crate) fn turns_on(&self, turned: u64) -> Result<(), StillOff> {
        let _one = self.switching();
        if self.board().switch.turned != turned {
            return Err(StillOff::TurnedOffAgain);
        }
        keeps_on(self.parts().records.as_deref()).map_err(|error| {
            log::warn!("that the hand is on is not kept: {error}");
            StillOff::NotKept
        })?;
        let mut board = self.board();
        if board.switch.turned != turned {
            return Err(StillOff::TurnedOffAgain);
        }
        board.switch.turned += 1;
        board.switch.told = HandSwitch {
            is_on: true,
            is_kept: Some(true),
            stopped: None,
        };
        board.tell_switch();
        self.has_changed();
        Ok(())
    }

    /// With it goes the light round the app. Not while an act is out: what became of it is still to be heard.
    pub(crate) fn lets_the_helper_go(&self, board: &Board) {
        let is_out = board.works.all().any(|work| work.sent.is_some());
        if !board.switch.is_on()
            && !is_out
            && let Some(life) = self.hand().living()
        {
            self.hand().end(life);
        }
    }
}

#[cfg(test)]
#[path = "switch_tests.rs"]
mod tests;
