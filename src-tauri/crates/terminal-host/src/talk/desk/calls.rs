//! Each call of a run is judged before it goes, one after another, on a thread of the terminal's own: the
//! judge may read a file, and the thread that hears every terminal waits for nothing.

use std::io;
use std::os::unix::net::UnixStream;
use std::panic::{AssertUnwindSafe, catch_unwind};
use std::sync::Arc;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::thread;
use std::time::{Duration, Instant};

use agent_talk::{ItemKey, PersonsWords, RunsOn, SaidAt, TurnLimit, WhyHeldBack};

use super::keeping::{CallOf, Keeper};
use super::{Listening, Tells, Told, Way, locked, write_by};
use crate::judging::{CallToJudge, Goes, Judged, JudgesCalls};
use crate::talk::hook::NOTHING_TO_SAY;
use crate::talk::report::{Report, ToolCall, is_idle, left_running};
use crate::talk::request::told_before_a_call;

/// The hook reads as soon as it wrote.
const READ_BY: Duration = Duration::from_secs(1);

/// What is made of the calls of one run as they come, before anything is told of them.
pub(super) struct Calls {
    calls: Sender<Call>,
    keeper: Option<Keeper>,
}

struct Call {
    at: SaidAt,
    tool: Box<ToolCall>,
    limit: TurnLimit,
    hook: UnixStream,
}

impl Calls {
    pub(super) fn start(judge: Arc<dyn JudgesCalls>, tells: Tells) -> io::Result<Self> {
        let turns = judge.keeps_turns();
        let keeper = turns.map(|turns| Keeper::start(turns, tells.clone()));
        let keeper = keeper.transpose()?;
        let (calls, coming) = channel();
        let judging = Judging {
            judge,
            keeper: keeper.clone(),
            tells,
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
    tells: Tells,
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
        let to_judge = CallToJudge {
            tool: &tool.tool_name,
            input: &tool.tool_input,
            server_from: tool.server_from(),
            mode: tool.permission_mode.as_deref(),
            folder: tool.cwd.as_deref(),
        };
        let judged = catch_unwind(AssertUnwindSafe(|| self.judge.judge(&to_judge, limit)));
        let judged = judged.unwrap_or_else(|_| Judged {
            goes: if limit == TurnLimit::Follows {
                Goes::AsClaudeCodeFinds
            } else {
                Goes::No(WhyHeldBack::NotJudged)
            },
            notes: Vec::new(),
            may_write: true,
        });
        let is_held_back = matches!(judged.goes, Goes::No(_));
        if judged.may_write
            && !is_held_back
            && let Some(keeper) = &self.keeper
        {
            let of = match tool.by.agent_id {
                None => CallOf::TheTalk,
                Some(_) => CallOf::AHelper,
            };
            keeper.before_a_write(at, tool.tool_use_id.clone(), of);
        }
        let line = match &judged.goes {
            Goes::AsClaudeCodeFinds => NOTHING_TO_SAY.to_owned(),
            Goes::Unasked => told_before_a_call("allow", None),
            Goes::OnlyAsked => told_before_a_call("ask", None),
            Goes::No(why) => told_before_a_call("deny", Some(for_the_agent(why))),
        };
        let line = format!("{line}\n");
        let is_read = write_by(Instant::now() + READ_BY, &hook, line.as_bytes()).is_some();
        let held_back = match judged.goes {
            Goes::No(why) => Some(why),
            // The hook refused it by itself.
            _ if !is_read && limit > TurnLimit::Follows => Some(WhyHeldBack::NotJudged),
            _ => None,
        };
        if held_back.is_some() || !judged.notes.is_empty() {
            let told = Told::Judged {
                call: ItemKey::new(tool.tool_use_id),
                held_back,
                notes: judged.notes,
            };
            self.tells.tell(at, told);
        }
    }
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
        WhyHeldBack::NotJudged => {
            "Atlas could not tell whether the person's limit lets this go, so it was not done.".to_owned()
        }
    }
}

impl Listening {
    /// A report came in whole. What it changes holds before the next one is looked at, since the next call may
    /// be judged by it.
    pub(super) fn arrived(&mut self, at: SaidAt, way: Way, written: &[u8], hook: &UnixStream) {
        let Some(calls) = &self.calls else {
            return;
        };
        let Some(report) = Report::read(written) else {
            return;
        };
        let keeper = calls.keeper();
        let mut door = locked(&self.door);
        let mut rests = |left_running| {
            door.limits.rests(left_running);
            if let Some(keeper) = keeper {
                keeper.rests();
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
                if let Ok(hook) = hook.try_clone() {
                    let call = Call {
                        at,
                        tool: Box::new(tool),
                        limit: door.limits.now(),
                        hook,
                    };
                    let _ = calls.calls.send(call);
                }
            }
            Report::PostToolUse(tool) | Report::PostToolUseFailure(tool) => {
                if tool.by.agent_id.is_none() {
                    door.limits.call_ended();
                }
                if let Some(keeper) = keeper {
                    keeper.ended(tool.tool_use_id);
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
