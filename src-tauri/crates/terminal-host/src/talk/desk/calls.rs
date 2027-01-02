//! Each call of a run is judged before it goes, one after another, on a thread of the terminal's own: the
//! judge may read a file, and the thread that hears every terminal waits for nothing.

use std::io;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;

use agent_talk::program::{Report, TalkProgram, ToolCall};
use agent_talk::{PersonsWords, RunsOn, SaidAt, StepState, TurnLimit, WhyHeldBack, WriteNote};
use uuid::Uuid;

use super::coming::{Come, Head};
use super::keeping::{CallOf, Keeper};
use super::reading_back::{Answered, Answers};
use super::{Door, Listening, Tells, Way, locked};
use crate::judging::{CallEnd, CallToJudge, Goes, Judged, JudgesCalls, MayWrite};
use crate::talk::channel::Connection;
use crate::talk::hook::NOTHING_TO_SAY;

/// What is made of the calls of one run as they come, before anything is told of them.
pub(super) struct Calls {
    calls: Sender<Call>,
    keeper: Option<Keeper>,
}

struct Call {
    at: SaidAt,
    tool: ToJudge,
    limit: TurnLimit,
    hook: Connection,
}

enum ToJudge {
    Seen(Box<ToolCall>),
    /// Its report cannot be read, and may name it all the same.
    NotSeen(Option<Box<ToolCall>>),
}

impl Calls {
    pub(super) fn start(
        program: &'static dyn TalkProgram,
        judge: Arc<dyn JudgesCalls>,
        tells: Tells,
    ) -> io::Result<Self> {
        let turns = judge.keeps_turns();
        let keeper = turns.map(|turns| Keeper::start(turns, tells.clone()));
        let keeper = keeper.transpose()?;
        let (calls, coming) = channel();
        let answers = Answers::start(keeper.clone(), tells)?;
        let judging = Judging {
            program,
            judge,
            keeper: keeper.clone(),
            answers,
        };
        thread::Builder::new()
            .name("agent calls".into())
            .spawn(move || judging.until_told_nothing(&coming))?;
        Ok(Self { calls, keeper })
    }

    pub(super) const fn keeper(&self) -> Option<&Keeper> {
        self.keeper.as_ref()
    }
}

struct Judging {
    program: &'static dyn TalkProgram,
    judge: Arc<dyn JudgesCalls>,
    keeper: Option<Keeper>,
    answers: Answers,
}

impl Judging {
    fn until_told_nothing(self, coming: &Receiver<Call>) {
        for call in coming {
            self.judge(call);
        }
    }

    fn judge(&self, call: Call) {
        let Call {
            at,
            tool,
            limit,
            hook,
        } = call;
        let judged = match &tool {
            ToJudge::Seen(tool) => self.found_of(tool, limit),
            ToJudge::NotSeen(_) => match self.judge.refuses_all() {
                Some(why) => refused(why),
                None if self.judge.may_hold_back() => not_seen(limit),
                None => heard_alone(),
            },
        };
        let tool = match tool {
            ToJudge::Seen(tool) => Some(tool),
            ToJudge::NotSeen(tool) => tool,
        };
        let call = match &tool {
            Some(tool) => tool.id.clone(),
            // Nothing ever tells that it ended.
            None => Uuid::new_v4().to_string(),
        };
        let of = match tool.as_ref().and_then(|tool| tool.by.agent_id.as_ref()) {
            None => CallOf::TheTalk,
            Some(_) => CallOf::AHelper,
        };
        let asks = self.program.has_a_call_asked();
        let goes = held_back_unless_asked(judged.goes, asks.as_deref());
        let is_held_back = matches!(goes, Goes::No(_));
        let may_write = Some(judged.may_write).filter(|writes| *writes != MayWrite::Nothing);
        if let (Some(keeper), Some(writes)) = (&self.keeper, &may_write)
            && !is_held_back
        {
            keeper.before_a_write(at, call.clone(), of, writes.clone());
        }
        if let (Some(keeper), None) = (&self.keeper, &may_write) {
            keeper.writes_nothing(call.clone());
        }
        let line = line_for(self.program, &goes, asks);
        self.answers.give(Answered {
            at,
            call,
            is_named: tool.is_some(),
            of,
            limit,
            goes,
            notes: judged.notes,
            may_write,
            hook,
            line,
        });
    }

    fn found_of(&self, tool: &ToolCall, limit: TurnLimit) -> Judged {
        let to_judge = CallToJudge {
            id: &tool.id,
            tool: &tool.tool,
            is_of_a_helper: tool.by.agent_id.is_some(),
            input: &tool.input,
            server_from: tool.server_from.as_deref(),
            mode: tool.mode.as_deref(),
            folder: tool.folder.as_deref(),
        };
        let judged = catch_unwind(AssertUnwindSafe(|| self.judge.judge(&to_judge, limit)));
        judged.unwrap_or_else(|_| Judged {
            goes: if limit == TurnLimit::Follows {
                Goes::AsTheProgramFinds
            } else {
                Goes::No(WhyHeldBack::NotJudged)
            },
            notes: Vec::new(),
            may_write: MayWrite::WhatACommandChanges,
        })
    }
}

/// What the call was given could not be read.
const NOT_SEEN_BY_THE_GUARD: &str = "not-seen-by-the-guard";

pub(super) fn of_the_guard(code: &str) -> WriteNote {
    WriteNote {
        place: String::new(),
        code: code.to_owned(),
        detail: String::new(),
    }
}

/// The person decides on what nobody else could look at, unless they let nothing be written.
fn not_seen(limit: TurnLimit) -> Judged {
    Judged {
        goes: if limit == TurnLimit::ReadsOnly {
            Goes::No(WhyHeldBack::NotJudged)
        } else {
            Goes::OnlyAsked
        },
        notes: vec![of_the_guard(NOT_SEEN_BY_THE_GUARD)],
        may_write: MayWrite::WhatACommandChanges,
    }
}

fn refused(why: WhyHeldBack) -> Judged {
    Judged {
        goes: Goes::No(why),
        notes: Vec::new(),
        may_write: MayWrite::Nothing,
    }
}

fn heard_alone() -> Judged {
    Judged {
        goes: Goes::AsTheProgramFinds,
        notes: Vec::new(),
        may_write: MayWrite::WhatACommandChanges,
    }
}

/// Not every program can be told to ask the person about a call. Where it cannot, the call is refused.
fn held_back_unless_asked(goes: Goes, asks: Option<&str>) -> Goes {
    match goes {
        Goes::OnlyAsked if asks.is_none() => Goes::No(WhyHeldBack::NotJudged),
        goes => goes,
    }
}

fn line_for(program: &dyn TalkProgram, goes: &Goes, asks: Option<String>) -> String {
    let refused = |why: &WhyHeldBack| program.refuses_a_call(&for_the_agent(why));
    let line = match goes {
        Goes::AsTheProgramFinds => NOTHING_TO_SAY.to_owned(),
        Goes::Unasked => {
            let goes = program.lets_a_call_go();
            goes.unwrap_or_else(|| NOTHING_TO_SAY.to_owned())
        }
        Goes::OnlyAsked => asks.unwrap_or_else(|| refused(&WhyHeldBack::NotJudged)),
        Goes::No(why) => refused(why),
    };
    format!("{line}\n")
}

/// The agent reads it, and nobody else.
pub(super) fn for_the_agent(why: &WhyHeldBack) -> String {
    match why {
        WhyHeldBack::ReadsOnly => {
            "The person limited this to reading, so nothing is written or run. Tell them what you would change."
                .to_owned()
        }
        WhyHeldBack::PersonsWords {
            file,
            words: PersonsWords::Job,
        } => format!(
            "Only the person writes in {file}, where the jobs they taught are kept, and this would change what \
             stands there. Do not write, move or remove anything there in any other way either. Tell them the rule \
             you would add or change, and they keep it themselves in Teach the AI."
        ),
        WhyHeldBack::PersonsWords { file, words } => {
            let what = match words {
                PersonsWords::Ruling => "`ruled_out`, which only the person adds or removes",
                PersonsWords::Reading => "what stands under `## My reading`, which is the person's",
                PersonsWords::Mine => "what stands under `## Mine`, which is the person's",
                PersonsWords::Job => "a job the person taught",
            };
            format!("This would change {what}, in {file}. Write it again and leave that as it is.")
        }
        WhyHeldBack::NotOfAtlas => {
            "This tool is of another server that took the name of Atlas's, so it is not used.".to_owned()
        }
        WhyHeldBack::NotForAHelper => {
            "Only the agent that the person talks to uses their apps. End here, and tell it what is to be done in the app."
                .to_owned()
        }
        WhyHeldBack::NotOfTheRound => {
            "This is no part of what this run may do, and nobody is here to ask. Leave it and go on with the rest; \
             a wiki page has to be a draft that fits the contract you were given."
                .to_owned()
        }
        WhyHeldBack::NotARead => {
            "This run only reads from a service, and the name of this tool does not say that it does only that. \
             Go on with the tools that read, and name in your answer what could not be done without this one."
                .to_owned()
        }
        WhyHeldBack::FolderLeftTheList => {
            "The person took this folder off Atlas's list, so nothing more is read, written or run in this \
             conversation. End here."
                .to_owned()
        }
        WhyHeldBack::NotJudged => {
            "Atlas could not tell whether the person's limit lets this go, so it was not done.".to_owned()
        }
    }
}

/// Whether the agent begins with a message that waited, once its turn is over.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum GoesOn {
    MayBe,
    /// It was stopped or says that it waits. Whoever judges hears of the next turn as that is told.
    No,
}

impl Listening {
    /// A report came in whole. What it changes holds before the next one is looked at, since the next call may
    /// be judged by it.
    pub(super) fn arrived(&self, head: Head, what: Come, hook: &Connection) -> Come {
        let is_judged = head.way == Way::Judges;
        let what = match what {
            Come::Report(written) => match self.program.report(&written) {
                Some(report) => {
                    self.hear_at_once(head, report, hook);
                    return Come::Report(written);
                }
                None if is_judged => {
                    let call = self.program.call_cut_off(&written, &written);
                    Come::NotSeen(call.map(Box::new))
                }
                None => return Come::Report(written),
            },
            what => what,
        };
        if let Come::NotSeen(call) = &what {
            self.have_judged(head.at, ToJudge::NotSeen(call.clone()), hook);
        }
        what
    }

    fn have_judged(&self, at: SaidAt, tool: ToJudge, hook: &Connection) {
        if let (Some(calls), Ok(hook)) = (&self.calls, hook.try_clone()) {
            let limit = locked(&self.door).limits.now();
            let call = Call {
                at,
                tool,
                limit,
                hook,
            };
            // Its thread ends only with this.
            let _ = calls.calls.send(call);
        }
    }

    fn hear_at_once(&self, Head { at, way }: Head, report: Report, hook: &Connection) {
        let Some(calls) = &self.calls else {
            return;
        };
        let keeper = calls.keeper();
        let mut door = locked(&self.door);
        let mut rests = |left_running, goes_on: GoesOn| {
            let Door { limits, turns, .. } = &mut *door;
            limits.rests(left_running);
            turns.rests(goes_on == GoesOn::MayBe && limits.works(), limits.now());
            if let Some(keeper) = keeper {
                keeper.rests(left_running);
            }
        };
        match report {
            Report::Prompt { text, .. } => {
                let Door { limits, turns, .. } = &mut *door;
                let joins = limits.works();
                let took = turns.of_the_first(self.program, &text, limits.prompt(&text));
                turns.prompt(took, joins, limits.now());
                if let Some(keeper) = keeper {
                    keeper.prompt(at);
                }
            }
            Report::CallBegins(tool) if way == Way::Judges => {
                drop(door);
                return self.have_judged(at, ToJudge::Seen(Box::new(tool)), hook);
            }
            Report::CallRefused(tool) => {
                if let Some(keeper) = keeper {
                    keeper.never_ran(tool.id);
                }
                return;
            }
            Report::CallEnded(tool, state) => {
                if tool.by.agent_id.is_none() {
                    door.limits.call_ended();
                    door.turns.call_ended();
                }
                if let Some(keeper) = keeper {
                    let how = match state {
                        StepState::Done => CallEnd::Done,
                        _ => CallEnd::FailedOrStopped,
                    };
                    keeper.ended(Box::new(tool), how);
                }
            }
            Report::Rests { left_running, .. } => {
                rests(left_running.unwrap_or(RunsOn::MayBe), GoesOn::MayBe);
            }
            Report::Interrupted if self.program.leaves_commands_at_a_stop() => {
                rests(RunsOn::MayBe, GoesOn::No);
            }
            Report::Interrupted => rests(RunsOn::Nothing, GoesOn::No),
            Report::WaitsForAMessage => rests(RunsOn::MayBe, GoesOn::No),
            _ => return,
        }
        // Where it cannot be taken away a hook that hears nothing refuses more than it has to.
        let _ = door.mark_limits(&self.folder);
    }
}

#[cfg(test)]
mod tests {
    use agent_programs::ClaudeCode;

    use super::*;

    #[test]
    fn a_call_that_must_be_asked_about_is_refused_where_the_program_cannot_be_told_to_ask() {
        let goes = held_back_unless_asked(Goes::OnlyAsked, None);
        assert_eq!(goes, Goes::No(WhyHeldBack::NotJudged));
        let refused = line_for(&ClaudeCode, &goes, None);
        assert!(refused.contains(r#""deny""#), "{refused}");
        assert_eq!(line_for(&ClaudeCode, &Goes::OnlyAsked, None), refused);
        let asks = ClaudeCode.has_a_call_asked();
        let asked = held_back_unless_asked(Goes::OnlyAsked, asks.as_deref());
        assert_eq!(asked, Goes::OnlyAsked);
        assert!(line_for(&ClaudeCode, &asked, asks).contains(r#""ask""#));
    }
}
