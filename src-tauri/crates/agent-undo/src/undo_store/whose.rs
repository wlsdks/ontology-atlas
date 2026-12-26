//! What a look found changed in a turn that is told by its calls, by whose it is.

use crate::content_store::ContentStore;
use crate::conversation_record::GroupFile;
use crate::told_turn::{NotTheAgents, ToldTurn, Whose, WhyCannotTell};

#[derive(Default)]
pub(super) struct Sorted {
    pub(super) agents: Vec<GroupFile>,
    pub(super) others: Vec<GroupFile>,
    pub(super) cannot_tell: Vec<(GroupFile, WhyCannotTell)>,
}

impl Sorted {
    pub(super) fn of(changed: Vec<GroupFile>, told: &ToldTurn, content: &ContentStore) -> Self {
        let mut sorted = Self::default();
        for file in changed {
            match told.whose(&file) {
                Whose::TheAgents { since, .. } if since == file.before => sorted.agents.push(file),
                Whose::TheAgents { since, before_it } => {
                    let is_kept = since.as_ref().is_none_or(|hash| content.keeps(hash));
                    if !is_kept {
                        // What the tool wrote over is known by its hash alone, so it cannot be put back.
                        let why = WhyCannotTell::OverTheAgents;
                        sorted.cannot_tell.push((file, why));
                        continue;
                    }
                    sorted.agents.push(GroupFile {
                        before: since.clone(),
                        ..file.clone()
                    });
                    let after = since;
                    sorted.not_the_agents(GroupFile { after, ..file }, before_it);
                }
                Whose::Not(whose) => sorted.not_the_agents(file, whose),
            }
        }
        sorted
    }

    fn not_the_agents(&mut self, file: GroupFile, whose: NotTheAgents) {
        match whose {
            NotTheAgents::Others => self.others.push(file),
            NotTheAgents::CannotTell(why) => self.cannot_tell.push((file, why)),
        }
    }
}
