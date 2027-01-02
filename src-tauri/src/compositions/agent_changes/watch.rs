//! The ear at the calls of a task's agent. It says no to none of them.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};
use std::sync::Arc;
use std::time::SystemTime;

use agent_programs::Tool;
use agent_steps::{CallWrites, StepDesk, WatchedTalk};
use agent_talk::program::ToolCall;
use agent_talk::{RunsOn, TurnLimit, WhyNoUndo};
use confined_files::epoch_milliseconds;
use started_work::{StartedWork, WatchesCalls};
use terminal_host::{
    AnswerKey, CallEnd, CallToJudge, FileToWrite, Goes, Judged, JudgesCalls, KeepsTurns, Leaves,
    MayWrite, Parted, Stands, StoodUntilThen,
};
use turn_judge::CallDoes;
use uuid::Uuid;

use crate::{FilesOfACall, ReadsCalls, TextOf};

pub(super) struct WatchesTasks {
    desk: Arc<StepDesk>,
}

impl WatchesTasks {
    pub(super) fn stand_by(work: &StartedWork, desk: &Arc<StepDesk>) {
        let desk = Arc::clone(desk);
        work.watch_calls_with(Arc::new(Self { desk }));
    }
}

impl WatchesCalls for WatchesTasks {
    fn of_task(&self, task: Uuid, agent: &str, folder: &Path) -> Arc<dyn JudgesCalls> {
        self.desk.looks_ahead(folder);
        Arc::new(OfAgent {
            desk: Arc::clone(&self.desk),
            task,
            agent: agent.to_owned(),
            folder: folder.to_path_buf(),
            calls: Tool::called(agent).map(Tool::calls),
        })
    }
}

struct OfAgent {
    desk: Arc<StepDesk>,
    task: Uuid,
    agent: String,
    folder: PathBuf,
    /// `None` for an agent whose calls nothing here can read.
    calls: Option<&'static dyn ReadsCalls>,
}

impl OfAgent {
    fn may_write(&self, call: &CallToJudge<'_>) -> MayWrite {
        let Some(calls) = self.calls else {
            return MayWrite::WhatNobodyTells;
        };
        match calls.does(call.tool, call.input, call.mode) {
            CallDoes::Reads | CallDoes::WritesItsPlan => return MayWrite::Nothing,
            CallDoes::Writes => {}
            CallDoes::Runs | CallDoes::NotKnown => return MayWrite::WhatACommandChanges,
        }
        let files = calls.files(call.tool, call.input, &|_| TextOf::NotKnown);
        let FilesOfACall::These(files) = files else {
            return MayWrite::WhatNobodyTells;
        };
        let works_in = call.folder.map_or(&*self.folder, Path::new);
        let files = files.into_iter().map(|file| FileToWrite {
            path: works_in.join(file.file).to_string_lossy().into_owned(),
            stands: Stands::NotRead,
            leaves: Leaves::NotKnown,
            stood_until_then: StoodUntilThen::NotKnown,
        });
        MayWrite::Files(files.collect())
    }
}

impl JudgesCalls for OfAgent {
    fn judge(&self, call: &CallToJudge<'_>, _: TurnLimit) -> Judged {
        Judged {
            goes: Goes::AsTheProgramFinds,
            notes: Vec::new(),
            may_write: self.may_write(call),
        }
    }

    fn may_hold_back(&self) -> bool {
        false
    }

    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
        Some(Box::new(KeepsSteps {
            talk: self.desk.watches(self.task, &self.agent, &self.folder),
            desk: Arc::clone(&self.desk),
            folder: self.folder.clone(),
            open: BTreeMap::new(),
            asked: BTreeSet::new(),
            heard: None,
        }))
    }
}

struct KeepsSteps {
    desk: Arc<StepDesk>,
    folder: PathBuf,
    talk: WatchedTalk,
    open: BTreeMap<String, CallWrites>,
    /// Those of the open ones that the person was asked about, with no answer that is known.
    asked: BTreeSet<String>,
    /// When what is told next was heard, in milliseconds since 1970.
    heard: Option<i64>,
}

fn written_by(writes: &MayWrite) -> Option<CallWrites> {
    Some(match writes {
        MayWrite::Nothing => return None,
        MayWrite::WhatACommandChanges
        | MayWrite::WhatNobodyTells
        | MayWrite::WhatItsReceiptsSay => CallWrites::Anything,
        MayWrite::Files(files) => {
            CallWrites::These(files.iter().map(|file| PathBuf::from(&file.path)).collect())
        }
    })
}

impl KeepsSteps {
    fn heard_at(&mut self) -> i64 {
        let now = || epoch_milliseconds(SystemTime::now());
        self.heard.take().unwrap_or_else(now)
    }

    fn opens(&mut self, call: &str, writes: &MayWrite) -> bool {
        let Some(writes) = written_by(writes) else {
            return false;
        };
        let heard = self.heard_at();
        self.talk.before_one_heard(call, &writes, heard);
        self.open.insert(call.to_owned(), writes);
        true
    }
}

impl KeepsTurns for KeepsSteps {
    fn hears(&mut self, at: SystemTime) {
        self.heard = Some(epoch_milliseconds(at));
    }

    /// The first call takes the look, so nothing is waited for here.
    fn begin(&mut self, still_running: &[String], _: RunsOn) -> Result<String, WhyNoUndo> {
        // Those of a helper go on, of the request that began them.
        self.open.retain(|call, _| still_running.contains(call));
        self.asked.retain(|call| still_running.contains(call));
        for (call, writes) in &self.open {
            self.talk.before(call, writes);
            if self.asked.contains(call) {
                self.talk.asks(Some(call));
            }
        }
        self.desk.looks_ahead(&self.folder);
        Ok(self
            .talk
            .asked(epoch_milliseconds(SystemTime::now()))
            .to_string())
    }

    fn before_a_write(&mut self, call: &str, writes: &MayWrite) {
        self.opens(call, writes);
    }

    fn may_have_written(&mut self, call: &str, writes: &MayWrite) {
        if self.opens(call, writes) {
            self.talk.went_without(call);
        }
    }

    fn went_meanwhile(&mut self, call: &str) {
        self.talk.went_without(call);
    }

    fn asks(&mut self, call: Option<&str>) {
        match call {
            Some(call) => drop(self.asked.insert(call.to_owned())),
            None => self.asked.extend(self.open.keys().cloned()),
        }
        self.talk.asks(call);
    }

    fn goes_on(&mut self, call: &str) {
        self.asked.remove(call);
        self.talk.goes_on(Some(call));
    }

    fn may_go_on(&mut self, calls: &[&str], key: AnswerKey) -> Parted {
        let key = agent_steps::AnswerKey {
            pressed_at: epoch_milliseconds(key.pressed),
            goes_at: key.goes_at,
        };
        match self.talk.may_go_on(calls, key) {
            agent_steps::Parted::InTime => Parted::InTime,
            agent_steps::Parted::NotYet => Parted::NotYet,
        }
    }

    fn may_have_gone_on(&mut self, calls: &[&str], key: AnswerKey) {
        let pressed_at = epoch_milliseconds(key.pressed);
        self.talk.may_have_gone_on(calls, pressed_at);
    }

    fn may_have_gone_unseen(&mut self, calls: &[&str]) {
        self.talk.may_have_gone_unseen(calls);
    }

    fn never_ran(&mut self, call: &str) {
        self.asked.remove(call);
        self.open.remove(call);
        self.talk.never_ran(call);
    }

    fn ended(&mut self, call: &ToolCall, how: CallEnd) {
        self.asked.remove(&call.id);
        let writes = self.open.remove(&call.id);
        let heard = self.heard_at();
        let names_its_files = matches!(writes, Some(CallWrites::These(_)));
        if how == CallEnd::FailedOrStopped && names_its_files {
            // A tool that failed mostly wrote nothing, so a change of its file may be the person's.
            self.talk.may_have_run(&call.id);
        } else {
            self.talk.ended_at(&call.id, heard);
        }
    }

    fn ended_unheard(&mut self) {}

    fn end(&mut self) {
        self.talk.ends();
    }
}

#[cfg(test)]
#[cfg(target_os = "macos")]
#[path = "answered_tests.rs"]
mod answered_tests;
#[cfg(test)]
#[cfg(unix)]
#[path = "watch_tests.rs"]
mod tests;
