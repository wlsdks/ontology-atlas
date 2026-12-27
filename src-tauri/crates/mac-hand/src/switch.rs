//! Whether agents may use the apps of this Mac at all. While it is off no call of an agent reaches the
//! helper, in this run and after a restart. Off is one file, and in an Atlas that is signed for it also an
//! item of a keychain in a group of Atlas's own: either one says it, so whoever removes the file turns
//! nothing on. Nothing an agent can call turns it on; a press of the person does.

use std::path::Path;
use std::time::Duration;

use hand_rules::names::BundleId;
use hand_rules::wire::{AskOf, ToldOf};
use turn_door::ConversationKey;

use crate::Desk;
use crate::at_work::Work;
use crate::atlas_hand::{Asked, Life, NoAnswer, answered};
use crate::board::Board;
use crate::kept_item::KeptItem;
use crate::marks::Mark;
use crate::operations::HandStateItem;
use crate::run::Run;
use crate::state::{HandSwitch, StoppedWork};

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

const SAYS_OFF: &str = "off";
const SAYS_ON: &str = "on";

/// What the keychain says of the switch.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Said {
    On,
    Off,
    /// It counts as off, and may say something else the next time.
    NotTold,
}

/// Without an item it is off, unless there are no picks either: then this is a first start or everything was
/// lost, and no app may be used before the person picks one. A text of a newer Atlas says off.
fn said_by(item: &dyn KeptItem, picks: &dyn KeptItem) -> Said {
    match item.text() {
        Ok(Some(text)) if text == SAYS_ON => Said::On,
        Ok(Some(_)) => Said::Off,
        Ok(None) => match picks.text() {
            Ok(None) => Said::On,
            Ok(Some(_)) => Said::Off,
            Err(_) => Said::NotTold,
        },
        Err(_) => Said::NotTold,
    }
}

fn tells_kept_on(board: &mut Board, is_kept: bool) {
    let is_kept = Some(is_kept);
    if board.switch.told.is_kept != is_kept {
        board.switch.told.is_kept = is_kept;
        board.tell_switch();
    }
}

/// On is kept once the item says so when it is read again.
fn keeps_on_in(item: &dyn KeptItem) -> bool {
    item.write(SAYS_ON).is_ok() && matches!(item.text(), Ok(Some(text)) if text == SAYS_ON)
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

/// What a press stopped, before anybody told what became of the acts on their way.
pub(crate) struct Halted {
    on_its_way: Vec<OnItsWay>,
    /// The stop the helper was sent.
    asked: Option<(Life, Asked)>,
    turned: u64,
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
    /// As it was left: on only where neither the file nor the keychain says off. What cannot be told of
    /// either counts as off.
    pub(crate) fn as_left(
        folder: Option<&Path>,
        item: Option<&dyn KeptItem>,
        picks: &dyn KeptItem,
    ) -> Self {
        let has_no_file =
            folder.is_none_or(|folder| matches!(Mark::TurnedOff.stands_in(folder), Ok(false)));
        let said = item.map(|item| said_by(item, picks));
        let is_on = has_no_file && said.is_none_or(|said| said == Said::On);
        // Off by the file alone, or because nothing could be read, may be on the next time.
        let is_kept = is_on || said.is_none_or(|said| said == Said::Off);
        Self {
            told: HandSwitch {
                is_on,
                is_kept: Some(is_kept),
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

impl Board {
    /// No call of an agent is let through from here on, and nothing it does begins. What it answers was on its
    /// way before.
    fn turns_off(&mut self) -> Vec<OnItsWay> {
        if self.switch.is_on() {
            self.switch.told = HandSwitch {
                is_on: false,
                is_kept: None,
                stopped: self.acted_last(),
            };
        }
        self.switch.told.is_kept = None;
        self.switch.turned += 1;
        self.is_turned();
        let works = self.works.all().map(|work| (work.of, work.name()));
        let works: Vec<_> = works.collect();
        for (of, app) in &works {
            self.talk(*of).stop(app.clone());
        }
        let which: Vec<_> = works.into_iter().map(|(of, _)| of).collect();
        let on_its_way = self.halts(&which);
        self.tell_switch();
        on_its_way
    }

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

    /// The helper is told to start none of the acts it was asked for before, and is not waited for.
    pub(crate) fn halted(&self, on_its_way: Vec<OnItsWay>, turned: u64) -> Halted {
        let living = self.hand().living();
        let asked = living.and_then(|life| Some((life, self.hand().send(life, AskOf::Stop {})?)));
        Halted {
            on_its_way,
            asked,
            turned,
        }
    }

    /// The act that can no longer be called back, once the helper has said which or takes too long to.
    pub(crate) fn went_out_of(&self, halted: Halted) -> Option<OnItsWay> {
        let word = halted
            .asked
            .and_then(|(life, asked)| answered(self.hand(), life, &asked, ANSWERS_A_STOP).ok());
        went_out(halted.on_its_way, word.as_ref())
    }

    fn halts_every_agent(&self) -> Halted {
        let (on_its_way, turned) = {
            let mut board = self.board();
            let on_its_way = board.turns_off();
            (on_its_way, board.switch.turned)
        };
        self.has_changed();
        self.halted(on_its_way, turned)
    }

    /// What of Off holds before a disk is asked for anything; [`Self::turns_off`] goes on from there.
    pub(crate) fn stops_every_agent(&self) {
        let halted = self.halts_every_agent();
        self.board().halted.insert(None, halted);
    }

    /// It holds from the first line on, whatever the helper and the disk do then.
    pub(crate) fn turns_off(&self) {
        let halted = {
            let mut board = self.board();
            let turned = board.switch.turned;
            // Turned since, it may be on again.
            board
                .halted
                .remove(&None)
                .filter(|halted| halted.turned == turned)
        };
        let halted = halted.unwrap_or_else(|| self.halts_every_agent());
        let turned = halted.turned;
        let gone = self.went_out_of(halted);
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
            self.tells_kept(self.keeps_off());
        }
    }

    /// Whether the next Atlas begins with it off. Each of the two is written whatever became of the other,
    /// the file first: a keychain that does not answer must not keep it from being written. Where there is an
    /// item it is what counts, since another program can remove the file.
    fn keeps_off(&self) -> bool {
        let in_file = Mark::TurnedOff.is_put(self.parts().records.as_deref());
        if let Err(error) = &in_file {
            log::warn!("no file says that the hand is off: {error}");
        }
        let item = self.parts().off.as_deref();
        item.map_or_else(|| in_file.is_ok(), |item| item.write(SAYS_OFF).is_ok())
    }

    /// The item first: the file stands until the item says on.
    fn keeps_on(&self) -> Result<(), StillOff> {
        let item = self.parts().off.as_deref();
        let is_taken = || {
            let taken = Mark::TurnedOff.is_taken(self.parts().records.as_deref());
            taken
                .inspect_err(|error| log::warn!("the file that says off stays: {error}"))
                .is_ok()
        };
        if item.is_none_or(keeps_on_in) && is_taken() {
            return Ok(());
        }
        // It is still off, so the item must not say on. Where it may, the person is told.
        if let Some(item) = item {
            self.tells_kept(item.write(SAYS_OFF).is_ok());
        }
        Err(StillOff::NotKept)
    }

    fn tells_kept(&self, is_kept: bool) {
        tells_kept_on(&mut self.board(), is_kept);
    }

    /// The first pick is where the keychain is first told that it is on: with picks and no word of the switch
    /// the next Atlas begins with it off. Nothing is written over what stands there.
    pub(crate) fn keeps_on_with_the_picks(&self) {
        let Some(item) = self.parts().off.as_deref() else {
            return;
        };
        let _one = self.switching();
        let folder = self.parts().records.as_deref();
        let has_no_file =
            folder.is_none_or(|folder| matches!(Mark::TurnedOff.stands_in(folder), Ok(false)));
        if self.board().switch.is_on() && has_no_file && item.text() == Ok(None) {
            let is_kept = keeps_on_in(item);
            let mut board = self.board();
            // Turned off meanwhile, that Off is still to be written and says itself whether it is kept.
            if board.switch.is_on() {
                tells_kept_on(&mut board, is_kept);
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
        self.keeps_on()?;
        let mut board = self.board();
        if board.switch.turned != turned {
            return Err(StillOff::TurnedOffAgain);
        }
        board.switch.turned += 1;
        board.is_turned();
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
