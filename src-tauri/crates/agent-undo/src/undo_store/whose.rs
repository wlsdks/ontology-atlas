//! Whose each change is that a look found, and what the record says of it.
//!
//! In a turn that is told by its calls, a file stays a question for as long as a call goes on that may have
//! written it. Each look asks it anew, from the text that stood as the question came up, with all that was
//! told of the file since. So neither the order in which calls end nor a look in between decides anything.

use std::collections::{BTreeMap, BTreeSet};

use confined_files::folded_name;

use super::state::{Rescanned, VaultState};
use super::{UndoStore, over_the_persons};
use crate::agent_window::SplitByTime;
use crate::content_store::ContentStore;
use crate::conversation_record::{ConversationRecord, GroupFile, id_of_a_doubt};
use crate::told_turn::{Began, NotTheAgents, ToldTurn, ToldWrite, Whose, WhyCannotTell};
use crate::vault_scan::{below_any, tracks};

/// Of one file, while a call that may have written it has not said what it wrote.
#[derive(Clone)]
pub(super) struct OpenQuestion {
    before: Option<String>,
    before_mode: Option<u32>,
    writes: Vec<ToldWrite>,
    /// The record holds the change as that until it is judged.
    doubt: Option<String>,
}

struct Asked {
    file: GroupFile,
    writes: Vec<ToldWrite>,
}

#[derive(Default)]
pub(super) struct Judged {
    pub(super) agents: Vec<GroupFile>,
    others: Vec<GroupFile>,
    cannot_tell: Vec<(GroupFile, WhyCannotTell)>,
    /// What was told of them is judged only once no call can say more.
    open: Vec<(Asked, WhyCannotTell)>,
    /// The doubts of the questions that were asked anew.
    withdrawn: Vec<String>,
    by_time: Option<ByTime>,
}

struct ByTime {
    joins_latest: bool,
    may_hold_others: bool,
}

impl UndoStore {
    pub(super) fn judged_by_calls(
        &self,
        state: &mut VaultState,
        rescanned: &Rescanned,
        told: &ToldTurn,
        not_seen_before: &BTreeSet<String>,
    ) -> Judged {
        let mut asked = self.asked(state, rescanned, told);
        asked.retain(|path, _| {
            !below_any(path, &rescanned.unseen) && !below_any(path, not_seen_before)
        });
        let questions = state.open_questions.values();
        let mut judged = Judged {
            withdrawn: questions
                .filter_map(|question| question.doubt.clone())
                .collect(),
            ..Judged::default()
        };
        let content = self.content(state);
        for (path, asked) in asked {
            let keeps_changing = rescanned.kept_changing.contains(&path);
            if keeps_changing && told.is_the_end() {
                judged.others.push(asked.file);
            } else if keeps_changing || told.may_say_more_of(&path) {
                judged.open.push((asked, told.why_it_is_open(&path)));
            } else {
                judged.judge(asked, told, &content);
            }
        }
        judged
    }

    /// Each file that changed, that a question is open about, or of which a tool says that it wrote it.
    fn asked(
        &self,
        state: &VaultState,
        rescanned: &Rescanned,
        told: &ToldTurn,
    ) -> BTreeMap<String, Asked> {
        let stands = |path: &str| {
            let version = rescanned.next.files.get(path);
            version.map(|version| version.hash.clone())
        };
        let as_it_stands = |path: &str| {
            let version = rescanned.next.files.get(path);
            let file = GroupFile {
                path: path.to_owned(),
                before: stands(path),
                after: stands(path),
                before_mode: version.and_then(|version| version.mode),
            };
            let writes = Vec::new();
            Asked { file, writes }
        };
        let mut asked: BTreeMap<String, Asked> = (rescanned.changed.iter())
            .map(|file| {
                let (file, writes) = (file.clone(), Vec::new());
                (file.path.clone(), Asked { file, writes })
            })
            .collect();
        for path in &rescanned.kept_changing {
            asked
                .entry(path.clone())
                .or_insert_with(|| as_it_stands(path));
        }
        for (path, question) in &state.open_questions {
            let again = asked
                .entry(path.clone())
                .or_insert_with(|| as_it_stands(path));
            again.file.before.clone_from(&question.before);
            again.file.before_mode = question.before_mode;
            again.writes.clone_from(&question.writes);
        }
        for write in told.writes() {
            let given = &write.replaced.path;
            let of_the_disk = || {
                let folded = folded_name(given);
                let mut known = asked.keys().chain(rescanned.next.files.keys());
                known.find(|path| folded_name(path) == folded).cloned()
            };
            let is_known = asked.contains_key(given) || rescanned.next.files.contains_key(given);
            let path = if is_known { None } else { of_the_disk() };
            let path = path.unwrap_or_else(|| given.clone());
            if let Some(asked) = asked.get_mut(&path) {
                asked.writes.push(write.clone());
                continue;
            }
            // It stands as before, so what it wrote stood in the copy or it wrote over somebody's words.
            if write.began == Began::PerhapsBefore || !tracks(&self.root, &path) {
                continue;
            }
            let mut unchanged = as_it_stands(&path);
            unchanged.writes.push(write.clone());
            asked.insert(path, unchanged);
        }
        for asked in asked.values_mut() {
            let file = asked.file.clone();
            asked.file = over_the_persons(file, &state.person_writes);
        }
        asked
    }
}

impl Judged {
    pub(super) fn by_time(found: SplitByTime, joins_latest: bool, may_hold_others: bool) -> Self {
        Self {
            agents: found.agents,
            others: found.others,
            by_time: Some(ByTime {
                joins_latest,
                may_hold_others,
            }),
            ..Self::default()
        }
    }

    fn judge(&mut self, asked: Asked, told: &ToldTurn, content: &ContentStore) {
        let Asked { file, writes } = asked;
        match told.whose(&file, &writes) {
            Whose::TheAgents { since, .. } if since == file.before => self.agents.push(file),
            Whose::TheAgents { since, before_it } => {
                let is_kept = since.as_ref().is_none_or(|hash| content.keeps(hash));
                if !is_kept {
                    // What the tool wrote over is known by its hash alone, so it cannot be put back.
                    let why = WhyCannotTell::OverTheAgents;
                    return self.not_the_agents(file, NotTheAgents::CannotTell(why));
                }
                self.agents.push(GroupFile {
                    before: since.clone(),
                    ..file.clone()
                });
                let after = since;
                self.not_the_agents(GroupFile { after, ..file }, before_it);
            }
            Whose::Not(_) if file.before == file.after => {
                let is_somebodys = |text: &Option<String>| {
                    *text != file.before && writes.iter().all(|one| one.replaced.after != *text)
                };
                let mut written_over = writes.iter().map(|one| &one.replaced.before);
                if written_over.any(is_somebodys) {
                    self.others.push(file);
                }
            }
            Whose::Not(whose) => self.not_the_agents(file, whose),
        }
    }

    fn not_the_agents(&mut self, file: GroupFile, whose: NotTheAgents) {
        match whose {
            NotTheAgents::CannotTell(why) if file.before != file.after => {
                self.cannot_tell.push((file, why));
            }
            NotTheAgents::Others | NotTheAgents::CannotTell(_) => self.others.push(file),
        }
    }

    pub(super) fn is_news(&self) -> bool {
        let is_doubted = |(asked, _): &(Asked, _)| asked.file.before != asked.file.after;
        !(self.agents.is_empty()
            && self.others.is_empty()
            && self.cannot_tell.is_empty()
            && self.withdrawn.is_empty())
            || self.open.iter().any(is_doubted)
    }

    pub(super) fn note_in(&self, record: &mut ConversationRecord, turn: u32, now_ms: i64) {
        for doubt in &self.withdrawn {
            record.withdraw_doubt(doubt);
        }
        // Over what the agent wrote before this look, as a formatter of the person's does.
        let (over_a_change, by_others): (Vec<_>, Vec<_>) =
            (self.others.iter().cloned()).partition(|file| {
                self.by_time.is_none()
                    && file.before != file.after
                    && record.touched_in(turn, &file.path)
            });
        let how = self.by_time.as_ref();
        record.record(
            turn,
            self.agents.clone(),
            how.is_some_and(|how| how.joins_latest),
            how.is_some_and(|how| how.may_hold_others),
            now_ms,
        );
        let over_a_change = over_a_change.into_iter();
        let over_a_change = over_a_change.map(|file| (file, WhyCannotTell::OverTheAgents));
        for (file, why) in self.cannot_tell.iter().cloned().chain(over_a_change) {
            record.note_cannot_tell(turn, file, why, now_ms);
        }
        for (asked, why) in &self.open {
            if asked.file.before != asked.file.after {
                record.note_not_told_yet(turn, asked.file.clone(), *why, now_ms);
            }
        }
        let by_others = by_others.into_iter().map(|file| file.path);
        record.note_changed_by_others(turn, by_others.collect());
    }

    /// Once the record is written.
    pub(super) fn into_open_questions(self, turn: u32) -> BTreeMap<String, OpenQuestion> {
        let open = self.open.into_iter().map(|(asked, _)| {
            let Asked { file, writes } = asked;
            let is_doubted = file.before != file.after;
            let question = OpenQuestion {
                doubt: is_doubted.then(|| id_of_a_doubt(turn, &file)),
                before: file.before,
                before_mode: file.before_mode,
                writes,
            };
            (file.path, question)
        });
        open.collect()
    }
}
