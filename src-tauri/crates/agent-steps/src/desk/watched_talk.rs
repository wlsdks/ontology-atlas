//! What one agent is heard to do in one worktree, and what of it the person is asked about first.

use std::collections::BTreeSet;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use confined_files::where_it_leads;
use uuid::Uuid;

use super::{
    CallKey, CallOver, CallWrites, Folder, Hold, OpenCall, Runs, StepDesk, TurnsOver, WAITS_FOR,
    locked,
};
use crate::step::OfRequest;
use crate::step_log::now_ms;
use crate::waits::Heard;

/// A key of the person's in the terminal that may be a yes, a no or no answer to a question there.
#[derive(Debug, Clone, Copy)]
pub struct AnswerKey {
    /// In milliseconds since 1970.
    pub pressed_at: i64,
    /// The program has it by then at the latest.
    pub goes_at: Instant,
}

/// Whether what stood before a key is told from what a call writes after it.
#[must_use]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Parted {
    InTime,
    /// The key need not wait, as it would in vain.
    NotYet,
}

/// The talk of one agent in one worktree. Dropped, it is as [`Self::ends`].
pub struct WatchedTalk {
    desk: Arc<StepDesk>,
    folder: PathBuf,
    talk: Uuid,
    of: OfRequest,
}

impl StepDesk {
    /// For the agent of `task` that begins to work in the worktree `folder`.
    pub fn watches(self: &Arc<Self>, task: Uuid, agent: &str, folder: &Path) -> WatchedTalk {
        WatchedTalk {
            desk: Arc::clone(self),
            folder: folder.to_path_buf(),
            talk: Uuid::new_v4(),
            of: OfRequest {
                task,
                agent: agent.to_owned(),
                request: Uuid::new_v4(),
                asked_at: now_ms(),
            },
        }
    }
}

impl WatchedTalk {
    fn watched(&self) -> Option<Arc<Mutex<Folder>>> {
        self.desk.folder(&self.folder)
    }

    fn key(&self, call: &str) -> CallKey {
        CallKey {
            talk: self.talk,
            call: call.to_owned(),
        }
    }

    /// What the agent does from now on is of the request that is answered.
    pub fn asked(&mut self, at: i64) -> Uuid {
        self.of.request = Uuid::new_v4();
        self.of.asked_at = at;
        self.of.request
    }

    /// `call` waits until this returns.
    pub fn before(&self, call: &str, writes: &CallWrites) {
        self.before_one_heard(call, writes, now_ms());
    }

    /// The same of a call that was told of at `heard`, in milliseconds since 1970.
    pub fn before_one_heard(&self, call: &str, writes: &CallWrites, heard: i64) {
        let began = Instant::now();
        self.opens(call, writes, heard, began + WAITS_FOR);
        if began.elapsed() > WAITS_FOR {
            self.went_without(call);
        }
    }

    /// `call` went on before anybody looked.
    pub fn went_without(&self, call: &str) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        if folder.open.contains_key(&self.key(call))
            && let Some(since) = &mut folder.since
        {
            since.is_late = true;
        }
    }

    /// Calls that begin or end at once need one look between them, so none is taken where the last began after
    /// this one was `heard`.
    fn opens(&self, call: &str, writes: &CallWrites, heard: i64, until: Instant) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        // A span has the calls of one request alone, or of all that ran at once. And of one that is open
        // nobody knows whether it runs, so what changed until now is its own at most.
        let is_apart =
            folder.has_an_unsure_call() || folder.requests() != BTreeSet::from([self.of.request]);
        let named: BTreeSet<String> = match writes {
            CallWrites::Anything => BTreeSet::new(),
            CallWrites::These(files) => files
                .iter()
                .filter_map(|file| below(&folder.top, &self.folder.join(file)))
                .collect(),
        };
        let hold = (is_apart || !folder.has_looked_since(heard)).then(|| {
            let hold = Hold::begins(&folder.top, named.iter());
            self.desk
                .turn_over(&mut folder, TurnsOver::BeforeACall(until));
            hold
        });
        let opens = OpenCall {
            of: self.of.clone(),
            may_write_anything: *writes == CallWrites::Anything,
            runs: Runs::AsToldOf,
            ended_at: None,
            maybe: BTreeSet::new(),
            writes: named,
        };
        let key = self.key(call);
        folder.open.insert(key.clone(), opens);
        if let Some(hold) = hold {
            hold.ends(&mut folder, &[key], until, &self.desk.settings.is_withheld);
        }
    }

    /// The program asks the person whether `call` may run, or one of the open ones where that is not known.
    /// What is written until the answer is not the agent's.
    pub fn asks(&self, call: Option<&str>) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        if let Some(key) = call.map(|call| self.key(call))
            && folder.open.contains_key(&key)
        {
            folder.is_now(&key, Runs::IsAsked);
            return;
        }
        for key in self.open_in(&folder) {
            folder.is_now(&key, Runs::SinceNobodyKnows);
        }
        if let Some(since) = &mut folder.since {
            since.is_unsure = true;
        }
    }

    /// The person let `call` go, or whichever was asked about, and it waits until this returns.
    pub fn goes_on(&self, call: Option<&str>) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        let is_it = |(key, open): &(&CallKey, &OpenCall)| {
            key.talk == self.talk
                && open.runs != Runs::AsToldOf
                && call.is_none_or(|call| call == key.call)
        };
        let asked = folder.open.iter().filter(is_it).map(|(key, _)| key.clone());
        let asked: Vec<CallKey> = asked.collect();
        if asked.is_empty() {
            return;
        }
        let began = Instant::now();
        let hold = Hold::begins(&folder.top, folder.named_by(&asked));
        self.desk.turn_over(&mut folder, TurnsOver::NowAndThen);
        // It waited until now, whatever a key before may have been.
        folder.may_run(&asked);
        for key in &asked {
            folder.is_now(key, Runs::AsToldOf);
        }
        hold.ends(
            &mut folder,
            &asked,
            began + WAITS_FOR,
            &self.desk.settings.is_withheld,
        );
        if began.elapsed() > WAITS_FOR
            && let Some(since) = &mut folder.since
        {
            since.is_late = true;
        }
    }

    /// They pressed `key` in the terminal, which may let any of `calls` go and waits until this returns. Nobody
    /// looks where the last two looks took longer than it waits.
    pub fn may_go_on(&self, calls: &[&str], key: AnswerKey) -> Parted {
        let Some(folder) = self.watched() else {
            return Parted::InTime;
        };
        let mut folder = locked(&folder);
        let calls = self.open_of(&folder, calls);
        if calls.is_empty() {
            return Parted::InTime;
        }
        if !folder.pace.may_be_over_by(key.goes_at) {
            return Parted::NotYet;
        }
        let hold = Hold::begins(&folder.top, folder.named_by(&calls));
        self.desk.turn_over(&mut folder, TurnsOver::BeforeAKey(key));
        folder.may_run(&calls);
        hold.ends(
            &mut folder,
            &calls,
            key.goes_at,
            &self.desk.settings.is_withheld,
        );
        Parted::InTime
    }

    /// The same of a key that the program has since `pressed_at`, in milliseconds since 1970. What changed since is
    /// named and left.
    pub fn may_have_gone_on(&self, calls: &[&str], pressed_at: i64) {
        let Some(folder) = self.watched() else {
            return;
        };
        let mut folder = locked(&folder);
        let calls = self.open_of(&folder, calls);
        if !calls.is_empty() {
            self.desk
                .turn_over(&mut folder, TurnsOver::AfterAKey(pressed_at));
            folder.may_run(&calls);
        }
    }

    /// The program has such a key, and nobody looks. All that changes from the last look to the next is named and
    /// left.
    pub fn may_have_gone_unseen(&self, calls: &[&str]) {
        if let Some(folder) = self.watched() {
            let mut folder = locked(&folder);
            for call in self.open_of(&folder, calls) {
                folder.is_now(&call, Runs::SinceNobodyKnows);
            }
        }
    }

    fn open_of(&self, folder: &Folder, calls: &[&str]) -> Vec<CallKey> {
        let keys = calls.iter().map(|call| self.key(call));
        keys.filter(|key| folder.open.contains_key(key)).collect()
    }

    pub fn ended(&self, call: &str) {
        self.ended_at(call, now_ms());
    }

    /// `at` is when that was heard, in milliseconds since 1970.
    pub fn ended_at(&self, call: &str, at: i64) {
        self.closes_one(call, CallOver::Ended, at);
    }

    /// It was refused, so nothing that was written is its own.
    pub fn never_ran(&self, call: &str) {
        self.closes_one(call, CallOver::NeverRan, now_ms());
    }

    /// It is over, and nobody says whether it wrote anything.
    pub fn may_have_run(&self, call: &str) {
        self.closes_one(call, CallOver::LeftOpen, now_ms());
    }

    fn closes_one(&self, call: &str, how: CallOver, at: i64) {
        if let Some(folder) = self.watched() {
            self.closes(&mut locked(&folder), &[self.key(call)], how, at);
        }
    }

    fn open_in(&self, folder: &Folder) -> Vec<CallKey> {
        let ours = folder.open.keys().filter(|key| key.talk == self.talk);
        ours.cloned().collect()
    }

    /// The agent stopped or left, and with it every call that is open.
    pub fn ends(&self) {
        if let Some(folder) = self.watched() {
            let mut folder = locked(&folder);
            let open = self.open_in(&folder);
            self.closes(&mut folder, &open, CallOver::LeftOpen, now_ms());
        }
    }

    fn closes(&self, folder: &mut Folder, calls: &[CallKey], how: CallOver, at: i64) {
        let before = folder.requests();
        let over: Vec<(CallKey, OpenCall)> = calls
            .iter()
            .filter_map(|key| folder.open.remove_entry(key))
            .collect();
        if over.is_empty() {
            return;
        }
        let mut ran = Vec::new();
        for (key, mut call) in over {
            let is_as_told = matches!(call.runs, Runs::AsToldOf | Runs::MayBe);
            let heard = match how {
                CallOver::Ended if is_as_told => Heard::ItEndedAt(at),
                CallOver::Ended | CallOver::LeftOpen => Heard::Nothing,
                CallOver::NeverRan => Heard::ItNeverRan,
            };
            folder.hears(&key, heard);
            // One that was asked about last waits for no answer any more.
            let was_refused = how == CallOver::LeftOpen && call.runs == Runs::IsAsked;
            // It was over before the last look.
            let is_told = matches!(heard, Heard::ItEndedAt(_)) && folder.has_looked_since(at);
            if was_refused || how == CallOver::NeverRan || is_told {
                continue;
            }
            call.ended_at = Some(at);
            if is_as_told {
                call.runs = if how == CallOver::Ended {
                    Runs::AsToldOf
                } else {
                    Runs::SinceNobodyKnows
                };
            }
            ran.push((key, call));
        }
        let mut is_written_in = false;
        if let Some(since) = &mut folder.since {
            let maybe = ran.iter().flat_map(|(_, call)| &call.maybe);
            since.unsure.extend(maybe.cloned());
            since.ended.extend(ran);
            is_written_in = !since.ended.is_empty();
        }
        let is_over = folder.open.is_empty();
        let is_apart = folder.has_an_unsure_call() || folder.requests() != before;
        if is_written_in || (!is_over && is_apart) {
            self.desk.turn_over(folder, TurnsOver::NowAndThen);
        }
        if is_over {
            folder.since = None;
            folder.awaits_only_what_waits();
        }
    }
}

impl Drop for WatchedTalk {
    fn drop(&mut self) {
        self.ends();
    }
}

/// The name of `path` from the top of the worktree. `None` for one that lies elsewhere.
fn below(top: &Path, path: &Path) -> Option<String> {
    let leads = where_it_leads(path.parent()?)?.join(path.file_name()?);
    let below = leads.strip_prefix(top).ok()?;
    let parts: Option<Vec<&str>> = below.iter().map(std::ffi::OsStr::to_str).collect();
    Some(parts?.join("/"))
}
