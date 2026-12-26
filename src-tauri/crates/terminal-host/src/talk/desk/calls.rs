//! Each call of a run is judged before it goes, one after another, on a thread of the terminal's own: the
//! judge may read a file, and the thread that hears every terminal waits for nothing.

use std::io;
use std::os::unix::net::UnixStream;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;
use std::time::SystemTime;

use agent_talk::{PersonsWords, RunsOn, SaidAt, TurnLimit, WhyHeldBack, WriteNote};
use uuid::Uuid;

use super::coming::{Come, Head};
use super::keeping::{CallOf, Keeper};
use super::reading_back::{Answered, Answers};
use super::{Listening, Tells, Way, locked};
use crate::judging::{CallToJudge, Goes, Judged, JudgesCalls, MayWrite};
use crate::talk::hook::NOTHING_TO_SAY;
use crate::talk::report::{Report, ServerOfTool, ToolCall, call_in, is_idle, left_running};
use crate::talk::request::told_before_a_call;

/// What is made of the calls of one run as they come, before anything is told of them.
pub(super) struct Calls {
    calls: Sender<Call>,
    keeper: Option<Keeper>,
}

struct Call {
    at: SaidAt,
    tool: ToJudge,
    limit: TurnLimit,
    hook: UnixStream,
}

enum ToJudge {
    Seen(Box<ToolCall>),
    /// Its report cannot be read, and may name it all the same.
    NotSeen(Option<Box<ToolCall>>),
}

impl Calls {
    pub(super) fn start(judge: Arc<dyn JudgesCalls>, tells: Tells) -> io::Result<Self> {
        let turns = judge.keeps_turns();
        let keeper = turns.map(|turns| Keeper::start(turns, tells.clone()));
        let keeper = keeper.transpose()?;
        let (calls, coming) = channel();
        let answers = Answers::start(keeper.clone(), tells)?;
        let judging = Judging {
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
            ToJudge::NotSeen(_) => not_seen(limit),
        };
        let tool = match tool {
            ToJudge::Seen(tool) => Some(tool),
            ToJudge::NotSeen(tool) => tool,
        };
        let call = match &tool {
            Some(tool) => tool.tool_use_id.clone(),
            // Nothing ever tells that it ended.
            None => Uuid::new_v4().to_string(),
        };
        let of = match tool.as_ref().and_then(|tool| tool.by.agent_id.as_ref()) {
            None => CallOf::TheTalk,
            Some(_) => CallOf::AHelper,
        };
        let since = SystemTime::now();
        let is_held_back = matches!(judged.goes, Goes::No(_));
        let may_write = Some(judged.may_write).filter(|writes| *writes != MayWrite::Nothing);
        if let (Some(keeper), Some(writes)) = (&self.keeper, &may_write)
            && !is_held_back
        {
            keeper.before_a_write(at, call.clone(), of, writes.clone());
        }
        let line = line_for(&judged.goes);
        self.answers.give(Answered {
            at,
            call,
            is_named: tool.is_some(),
            of,
            since,
            limit,
            goes: judged.goes,
            notes: judged.notes,
            may_write,
            hook,
            line,
        });
    }

    fn found_of(&self, tool: &ToolCall, limit: TurnLimit) -> Judged {
        let to_judge = CallToJudge {
            tool: &tool.tool_name,
            input: &tool.tool_input,
            server_from: tool.mcp_server.as_ref().and_then(ServerOfTool::from),
            mode: tool.permission_mode.as_deref(),
            folder: tool.cwd.as_deref(),
        };
        let judged = catch_unwind(AssertUnwindSafe(|| self.judge.judge(&to_judge, limit)));
        judged.unwrap_or_else(|_| Judged {
            goes: if limit == TurnLimit::Follows {
                Goes::AsClaudeCodeFinds
            } else {
                Goes::No(WhyHeldBack::NotJudged)
            },
            notes: Vec::new(),
            may_write: MayWrite::AnyFile,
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
        may_write: MayWrite::AnyFile,
    }
}

fn line_for(goes: &Goes) -> String {
    let line = match goes {
        Goes::AsClaudeCodeFinds => NOTHING_TO_SAY.to_owned(),
        Goes::Unasked => told_before_a_call("allow", None),
        Goes::OnlyAsked => told_before_a_call("ask", None),
        Goes::No(why) => told_before_a_call("deny", Some(for_the_agent(why))),
    };
    format!("{line}\n")
}

/// Claude reads it, and nobody else.
fn for_the_agent(why: &WhyHeldBack) -> String {
    match why {
        WhyHeldBack::ReadsOnly => {
            "The person limited this to reading, so nothing is written or run. Tell them what you would change."
                .to_owned()
        }
        WhyHeldBack::PersonsWords { file, words } => {
            let what = match words {
                PersonsWords::Ruling => "`ruled_out`, which only the person adds or removes",
                PersonsWords::Reading => "what stands under `## My reading`, which is the person's",
                PersonsWords::Mine => "what stands under `## Mine`, which is the person's",
            };
            format!("This would change {what}, in {file}. Write it again and leave that as it is.")
        }
        WhyHeldBack::NotOfAtlas => {
            "This tool is of another server that took the name of Atlas's, so it is not used.".to_owned()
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
        WhyHeldBack::NotJudged => {
            "Atlas could not tell whether the person's limit lets this go, so it was not done.".to_owned()
        }
    }
}

impl Listening {
    /// A report came in whole. What it changes holds before the next one is looked at, since the next call may
    /// be judged by it.
    pub(super) fn arrived(&self, head: Head, what: Come, hook: &UnixStream) -> Come {
        let is_judged = head.way == Way::Judges;
        let what = match what {
            Come::Report(written) => match Report::read(&written) {
                Some(report) => {
                    self.hear_at_once(head, report, hook);
                    return Come::Report(written);
                }
                None if is_judged => Come::NotSeen(call_in(&written, &written).map(Box::new)),
                None => return Come::Report(written),
            },
            what => what,
        };
        if let Come::NotSeen(call) = &what {
            self.have_judged(head.at, ToJudge::NotSeen(call.clone()), hook);
        }
        what
    }

    fn have_judged(&self, at: SaidAt, tool: ToJudge, hook: &UnixStream) {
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

    fn hear_at_once(&self, Head { at, way }: Head, report: Report, hook: &UnixStream) {
        let Some(calls) = &self.calls else {
            return;
        };
        let keeper = calls.keeper();
        let mut door = locked(&self.door);
        let mut rests = |left_running| {
            door.limits.rests(left_running);
            if let Some(keeper) = keeper {
                keeper.rests(left_running);
            }
        };
        match report {
            Report::UserPromptSubmit { prompt } => {
                door.limits.prompt(&prompt);
                if let Some(keeper) = keeper {
                    keeper.prompt(at);
                }
            }
            Report::PreToolUse(tool) if way == Way::Judges => {
                drop(door);
                return self.have_judged(at, ToJudge::Seen(Box::new(tool)), hook);
            }
            Report::PermissionDenied(tool) => {
                if let Some(keeper) = keeper {
                    keeper.never_ran(tool.tool_use_id);
                }
                return;
            }
            Report::PostToolUse(tool) | Report::PostToolUseFailure(tool) => {
                if tool.by.agent_id.is_none() {
                    door.limits.call_ended();
                }
                if let Some(keeper) = keeper {
                    keeper.ended(tool.tool_use_id, at);
                }
            }
            Report::Stop {
                background_tasks, ..
            } => rests(left_running(background_tasks.as_deref())),
            Report::StopFailure { .. } => rests(RunsOn::MayBe),
            Report::Interrupt {} => rests(RunsOn::Nothing),
            // It waits for a message, so its turn ended and nothing told how.
            Report::Notification { notification_type } if is_idle(notification_type.as_deref()) => {
                rests(RunsOn::MayBe);
            }
            _ => return,
        }
        // Where it cannot be taken away a hook that hears nothing refuses more than it has to.
        let _ = door.mark_limits(&self.folder);
    }
}
