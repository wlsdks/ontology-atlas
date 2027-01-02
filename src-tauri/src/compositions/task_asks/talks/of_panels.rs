//! What only a panel's conversation has: another agent may go on with it, and one that has nothing to do is ended.
//! The terminals are shared with Work, and a panel is left far more often than it is closed.

use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use agent_talk::{Ended, FailedBy, Heard, LastWords, RunsOn, Said, SaidAt, TurnLimit};
use terminal_host::{FileState, HearsTalk};
use turn_engine::{Hears, Talk, TalkStanding};

use crate::compositions::task_asks::panels::{PanelTalk, RunKind};

use super::{CAN, HeldTalk, HeldTalks, OfTalk, Whose};

pub(super) const IDLE_ENDS_AFTER: Duration = Duration::from_mins(10);
/// A run that no panel shows answers once. It has this long to write down what was said, and goes on as any other.
const ANSWERED_ENDS_AFTER: Duration = Duration::from_secs(30);
/// Of those whose terminal is held no more. A panel may still show one, and go on with it.
const MOST_LET_GO: usize = 12;

/// Is told whether the agent was ended.
type ToldOfTheEnd = Box<dyn FnOnce(bool) + Send>;
/// Ends the agent of a terminal unless the person is at it, without a wait: whoever asks hears every terminal.
pub(crate) type Ends = Arc<dyn Fn(&str, ToldOfTheEnd) + Send + Sync>;

pub(super) struct OfOnePanel {
    pub(super) talk: Arc<PanelTalk>,
    ends_after: Duration,
}

/// How long the agent has had nothing to do.
#[derive(Default)]
pub(super) struct Pause {
    since: Option<Instant>,
    messages_on_their_way: usize,
    is_ending: bool,
}

impl HeldTalk {
    /// Whether its agent waits for a message and for nothing else, also where it was started with none. That one
    /// goes on from the last turn of the agent before it, if any.
    fn has_nothing_to_do(&self) -> bool {
        let was_given_none = || {
            let view = self.talk.view();
            let is_heard = matches!(view.hears, Hears::Yes | Hears::AtItsLine);
            let panel = self.panel.as_ref();
            is_heard
                && matches!(
                    view.stands,
                    TalkStanding::NoTurn
                        | TalkStanding::Answered
                        | TalkStanding::Stopped
                        | TalkStanding::Failed
                )
                && panel.is_some_and(|panel| panel.talk.awaits_message())
        };
        let is_at_rest = self.talk.is_at_rest() || was_given_none();
        is_at_rest && self.pause.messages_on_their_way == 0
    }

    /// When the agent is to be ended where nothing happens before. `None` while it has something to do, or is
    /// being ended.
    pub(super) fn pause_ends_at(&mut self, now: Instant) -> Option<Instant> {
        let ends_after = self.panel.as_ref()?.ends_after;
        let has_nothing_to_do = self.has_nothing_to_do();
        let pause = &mut self.pause;
        if !has_nothing_to_do {
            pause.since = None;
            return None;
        }
        let since = *pause.since.get_or_insert(now);
        (!pause.is_ending).then(|| since + ends_after)
    }

    fn begins_to_end(&mut self, now: Instant) -> bool {
        let is_due = self.pause_ends_at(now).is_some_and(|at| at <= now);
        self.pause.is_ending |= is_due;
        is_due
    }
}

/// A message is on its way to the agent, which is not ended until it is dropped.
pub(crate) struct OnItsWay {
    talks: Arc<HeldTalks>,
    terminal: String,
}

impl Drop for OnItsWay {
    fn drop(&mut self) {
        let mut held = self.talks.held();
        let of = held.iter_mut().find(|(of, _)| of.terminal == self.terminal);
        if let Some((_, one)) = of {
            one.pause.messages_on_their_way -= 1;
            one.pause.since = None;
        }
    }
}

impl HeldTalks {
    /// `None` where the agent is being ended.
    pub(crate) fn begins_to_send(self: &Arc<Self>, terminal: &str) -> Option<OnItsWay> {
        let mut held = self.held();
        let (_, one) = held.iter_mut().find(|(of, _)| of.terminal == terminal)?;
        if one.pause.is_ending {
            return None;
        }
        one.pause.messages_on_their_way += 1;
        Some(OnItsWay {
            talks: Arc::clone(self),
            terminal: terminal.to_owned(),
        })
    }

    /// Whether the agent has nothing to do. No message goes to it then until it ended or [did not](Self::stays).
    pub(crate) fn begins_to_leave(&self, terminal: &str) -> bool {
        let mut held = self.held();
        let mut talks = held.iter_mut();
        let of = talks.find(|(of, _)| of.terminal == terminal);
        of.is_some_and(|(_, one)| {
            let is_idle = one.has_nothing_to_do();
            one.pause.is_ending |= is_idle;
            is_idle
        })
    }

    pub(crate) fn stays(&self, terminal: &str) {
        let of = {
            let held = self.held();
            held.keys().find(|of| of.terminal == terminal).cloned()
        };
        if let Some(of) = of {
            self.did_not_end(&of);
        }
    }

    /// A message with this limit is on its way to the agent of the terminal.
    pub(crate) fn takes_message(&self, terminal: &str, limit: TurnLimit) {
        let held = self.held();
        let one = held.get(&OfTalk::new(Whose::Panel, terminal));
        if let Some((one, panel)) = one.and_then(|one| Some((one, one.panel.as_ref()?))) {
            panel.talk.takes_message(limit, one.talk.is_at_rest());
        }
    }

    pub(crate) fn limit(&self, terminal: &str) -> TurnLimit {
        let held = self.held();
        let one = held.get(&OfTalk::new(Whose::Panel, terminal));
        let panel = one.and_then(|one| one.panel.as_ref());
        panel.map_or(TurnLimit::Follows, |panel| panel.talk.limit())
    }

    /// Holds what was read of a conversation that no agent runs, for whoever shows it or goes on with it.
    pub(crate) fn bring_back(&self, talk: &Arc<PanelTalk>, terminal: &str, read: Vec<Heard>) {
        let mut said = Talk::new(CAN);
        let now = Instant::now();
        for heard in read {
            said.hear(heard, now);
        }
        said.changes();
        let of = OfTalk::new(Whose::Panel, terminal);
        let panel = OfOnePanel {
            talk: Arc::clone(talk),
            ends_after: self.idle_ends_after,
        };
        let one = HeldTalk::new(&of, said, Some(panel));
        talk.moves_to(Some(terminal.to_owned()));
        self.held().insert(of.clone(), one);
        self.let_go(&of);
    }

    /// Whether an agent may still run there.
    pub(crate) fn is_heard(&self, terminal: &str) -> bool {
        let held = self.held();
        let one = held.get(&OfTalk::new(Whose::Panel, terminal));
        one.is_some_and(|one| {
            one.let_go_at.is_none() && one.talk.view().stands != TalkStanding::Ended
        })
    }

    pub(crate) fn holds(&self, terminal: &str) -> bool {
        self.held()
            .contains_key(&OfTalk::new(Whose::Panel, terminal))
    }

    /// The terminals of every conversation of the fix.
    pub(crate) fn of_fix(&self, fix: &str) -> Vec<String> {
        self.of_run(&RunKind::OnAFix(fix.to_owned()))
    }

    /// The terminals of the runs that no panel shows.
    pub(crate) fn on_no_list(&self) -> Vec<String> {
        self.of_run(&RunKind::OnNoList)
    }

    fn of_run(&self, run: &RunKind) -> Vec<String> {
        let held = self.held();
        let of_it = held.iter().filter(|(_, one)| {
            let panel = one.panel.as_ref();
            panel.is_some_and(|panel| panel.talk.run == *run)
        });
        of_it.map(|(of, _)| of.terminal.clone()).collect()
    }

    /// The program of the new terminal did not start, so the conversation is where it was.
    pub(crate) fn did_not_open(&self, talk: &PanelTalk, before: Option<String>) {
        let Some(new) = talk.moves_to(before) else {
            return;
        };
        if !talk.is_in(&new) {
            self.forget(|of| *of == OfTalk::new(Whose::Panel, &new));
        }
    }

    /// The conversation went on in another terminal. What this one has goes with it, or at once where it is held
    /// no more.
    pub(crate) fn went_on_from(&self, terminal: &str) {
        let of = OfTalk::new(Whose::Panel, terminal);
        let is_let_go = {
            let held = self.held();
            held.get(&of).is_some_and(|one| one.let_go_at.is_some())
        };
        if is_let_go {
            self.forget(|one| *one == of);
        }
    }

    fn begin_in_a_panel(&self, terminal: &str, before: Option<&str>, panel: OfOnePanel) {
        let mut held = self.held();
        let earlier = before.and_then(|before| {
            let of = OfTalk::new(Whose::Panel, before);
            let one = held.get_mut(&of)?;
            self.has_gone(&of, one);
            Some(one.talk.going_on())
        });
        let of = OfTalk::new(Whose::Panel, terminal);
        let talk = earlier.unwrap_or_else(|| Talk::new(CAN));
        let one = HeldTalk::new(&of, talk, Some(panel));
        held.insert(of, one);
    }

    /// The agent has ended, whether or not that was heard yet.
    fn has_gone(&self, of: &OfTalk, one: &mut HeldTalk) {
        let gone = Heard {
            at: SaidAt::from(SystemTime::now()),
            said: Said::Gone,
        };
        one.talk.hear(gone, Instant::now());
        self.tell_changes(of, one);
    }

    /// Says of the turn that runs in the terminal why its agent is ended.
    pub(crate) fn lost_its_folder(&self, terminal: &str) {
        let of = OfTalk::new(Whose::Panel, terminal);
        let mut held = self.held();
        let Some(one) = held.get_mut(&of) else {
            return;
        };
        let last = one.talk.view().turns.last();
        let Some(turn) = last.filter(|turn| turn.ended.is_none()) else {
            return;
        };
        let ends = Heard {
            at: SaidAt::from(SystemTime::now()),
            said: Said::Rests {
                turn: turn.id.clone(),
                how: Ended::Failed {
                    by: FailedBy::FolderLeftTheList,
                },
                last: LastWords::NotTold,
                left_running: RunsOn::MayBe,
            },
        };
        one.talk.hear(ends, Instant::now());
        self.tell_changes(&of, one);
    }

    fn begins_to_end(&self, of: &OfTalk, now: Instant) -> bool {
        let mut held = self.held();
        held.get_mut(of).is_some_and(|one| one.begins_to_end(now))
    }

    fn did_not_end(&self, of: &OfTalk) {
        if let Some(one) = self.held().get_mut(of) {
            one.pause.is_ending = false;
            one.pause.since = None;
        }
    }

    /// Keeps what was said, of the newest few. Those that were only read for a task are counted apart, so that
    /// looking through many tasks takes no conversation from a panel.
    pub(super) fn let_go(&self, of: &OfTalk) {
        let oldest = {
            let mut held = self.held();
            let is_read = |one: &HeldTalk| one.read_from.is_some();
            let was_read = held.get(of).is_some_and(is_read);
            if let Some(one) = held.get_mut(of) {
                self.has_gone(of, one);
                one.let_go_at = Some(Instant::now());
            }
            let alike = held.iter().filter(|(_, one)| is_read(one) == was_read);
            let let_go = alike.filter_map(|(of, one)| {
                let at = one.let_go_at?;
                Some((at, of.clone()))
            });
            let mut let_go: Vec<_> = let_go.collect();
            let_go.sort_unstable();
            let too_many = let_go.len().saturating_sub(MOST_LET_GO);
            let_go.truncate(too_many);
            let_go
        };
        self.forget(|of| oldest.iter().any(|(_, one)| one == of));
    }
}

/// As Claude Code calls it.
const PLAN: &str = "plan";
type StateOfFile = Arc<dyn Fn(&PanelTalk) -> Option<FileState> + Send + Sync>;

/// Hears the agent of a panel, whichever terminal it gets.
pub(crate) struct OfPanel {
    pub(crate) talks: Arc<HeldTalks>,
    pub(crate) ends: Ends,
    pub(crate) talk: Arc<PanelTalk>,
    pub(crate) state_of_file: StateOfFile,
    /// Of a run that nobody sees.
    pub(crate) ceiling: Option<Ceiling>,
}

/// Ends the run whatever it does and whatever stands in its terminal.
pub(crate) struct Ceiling {
    pub(crate) at: Instant,
    pub(crate) ends: Arc<dyn Fn(&str) + Send + Sync>,
}

impl OfPanel {
    /// The agent has gone, so what its file says later is not from here.
    fn leaves_its_file(&self) {
        self.talk.is_as_its_file((self.state_of_file)(&self.talk));
    }
}

impl HearsTalk for OfPanel {
    fn opened(&self, terminal: &str) {
        let before = self.talk.moves_to(Some(terminal.to_owned()));
        let panel = OfOnePanel {
            talk: Arc::clone(&self.talk),
            ends_after: match self.talk.run {
                RunKind::OnNoList => ANSWERED_ENDS_AFTER.min(self.talks.idle_ends_after),
                RunKind::InTheFolder | RunKind::OnAFix(_) => self.talks.idle_ends_after,
            },
        };
        self.talks
            .begin_in_a_panel(terminal, before.as_deref(), panel);
    }

    fn hear(&self, terminal: &str, said: Vec<Heard>, now: Instant) -> Option<Instant> {
        for one in &said {
            match &one.said {
                Said::GoesOnAs { session } => self.talk.goes_on_as(terminal, session.as_ref()),
                Said::Rests { .. } => self.talk.rests(),
                Said::Works { .. } => self.talk.works(terminal),
                Said::TellsNothing => self.talk.tells_nothing(terminal),
                Said::Person {
                    text: Some(text), ..
                } => self.talk.says(terminal, text),
                Said::RunsWith {
                    mode: Some(mode), ..
                } => self.talk.runs_in(terminal, mode == PLAN),
                Said::Gone if self.talk.is_in(terminal) => self.leaves_its_file(),
                _ => {}
            }
        }
        let of = OfTalk::new(Whose::Panel, terminal);
        let again_at = self.talks.hear_of(&of, said, now);
        // Before the end at rest, whose own answer may be minutes away.
        if let Some(ceiling) = self.ceiling.as_ref().filter(|ceiling| ceiling.at <= now) {
            (ceiling.ends)(terminal);
            return Some(now + self.talks.idle_ends_after);
        }
        if self.talks.begins_to_end(&of, now) {
            let (talks, terminal) = (Arc::clone(&self.talks), of.terminal.clone());
            let ended = move |has_ended: bool| {
                if !has_ended {
                    talks.did_not_end(&of);
                }
            };
            (self.ends)(&terminal, Box::new(ended));
            // It looks again by then, where the person was at the terminal.
            return Some(now + self.talks.idle_ends_after);
        }
        let Some(ceiling) = &self.ceiling else {
            return again_at;
        };
        Some(again_at.map_or(ceiling.at, |at| at.min(ceiling.at)))
    }

    fn forgotten(&self, terminal: &str) {
        let of = OfTalk::new(Whose::Panel, terminal);
        if self.talk.is_in(terminal) {
            self.leaves_its_file();
            self.talks.let_go(&of);
        } else {
            self.talks.forget(|one| *one == of);
        }
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::channel;

    use agent_talk::{Ended, ItemKey, LastWords, RunsOn};
    use uuid::Uuid;

    use super::*;
    use crate::compositions::task_asks::kept_talks::{KeptPanel, KeptTalk};

    fn panel(
        talks: &Arc<HeldTalks>,
        ends: impl Fn(&str, ToldOfTheEnd) + Send + Sync + 'static,
    ) -> OfPanel {
        OfPanel {
            talks: Arc::clone(talks),
            ends: Arc::new(ends),
            state_of_file: Arc::new(|_| None),
            ceiling: None,
            talk: Arc::new(PanelTalk::new(
                "/vault".into(),
                RunKind::InTheFolder,
                KeptTalk::new(
                    Uuid::new_v4(),
                    "one".into(),
                    KeptPanel::OfTheFolder,
                    "atlas-vault-a".into(),
                ),
                Box::new(|_| None),
            )),
        }
    }

    fn answers() -> Vec<Heard> {
        let turn = ItemKey::new("t1");
        let says = |second: u64, said: Said| Heard {
            at: SaidAt::epoch_micros(second * 1_000_000),
            said,
        };
        let rests = Said::Rests {
            turn: turn.clone(),
            how: Ended::Whole,
            last: LastWords::Read("done".into()),
            left_running: RunsOn::Nothing,
        };
        vec![says(1, Said::Works { turn }), says(2, rests)]
    }

    #[test]
    fn a_message_and_an_end_exclude_each_other() {
        let talks = Arc::new(HeldTalks::new());
        let (asked, was_asked) = channel::<ToldOfTheEnd>();
        let panel = panel(&talks, move |_, ended| asked.send(ended).unwrap());
        panel.opened("one");
        // Its last words are waited for, as they may still come.
        let ended = Instant::now();
        let now = panel.hear("one", answers(), ended).unwrap();
        assert_eq!(
            panel.hear("one", Vec::new(), now),
            Some(now + IDLE_ENDS_AFTER)
        );
        assert_eq!(
            panel.hear("one", answers(), now),
            Some(now + IDLE_ENDS_AFTER)
        );

        let sending = talks.begins_to_send("one").unwrap();
        let later = now + IDLE_ENDS_AFTER;
        panel.hear("one", Vec::new(), later);
        drop(sending);
        assert_eq!(
            panel.hear("one", Vec::new(), later),
            Some(later + IDLE_ENDS_AFTER),
            "it is counted from the message on"
        );
        assert!(was_asked.try_recv().is_err());

        let later = later + IDLE_ENDS_AFTER;
        panel.hear("one", Vec::new(), later);
        let ended = was_asked.try_recv().unwrap();
        assert!(talks.begins_to_send("one").is_none());
        panel.hear("one", Vec::new(), later + IDLE_ENDS_AFTER);
        assert!(was_asked.try_recv().is_err(), "one end at a time");
        // The person was at the terminal, so it takes messages again.
        ended(false);
        assert!(talks.begins_to_send("one").is_some());
    }

    #[test]
    fn what_was_said_is_kept_of_the_newest_few_that_have_no_terminal() {
        let talks = Arc::new(HeldTalks::new());
        let is_held = |terminal: &str| {
            let of = OfTalk::new(Whose::Panel, terminal);
            talks.attach(&of).is_some()
        };
        for n in 0..=MOST_LET_GO {
            let terminal = n.to_string();
            let panel = panel(&talks, |_, _| {});
            panel.opened(&terminal);
            panel.forgotten(&terminal);
        }
        assert!(!is_held("0") && is_held("1") && is_held(&MOST_LET_GO.to_string()));

        let file = tempfile::NamedTempFile::new().unwrap();
        let stands = FileState::fixture_of(file.as_file());
        let reads = |task| talks.hold_of_task(task, answers(), stands).unwrap();
        let only_read: Vec<Uuid> = (0..=MOST_LET_GO).map(|_| Uuid::new_v4()).collect();
        for task in &only_read {
            reads(*task);
        }
        assert!(is_held("1"), "a panel may still show it");
        assert_eq!(talks.read_of_task(only_read[0], stands), None);
        assert!(talks.read_of_task(only_read[1], stands).is_some());

        let moves = panel(&talks, |_, _| {});
        moves.opened("before");
        moves.opened("after");
        moves.forgotten("before");
        assert!(!is_held("before") && is_held("after"));
    }
}
