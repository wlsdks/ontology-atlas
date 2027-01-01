//! The name and email a repository had of its own, which a choice would write over. They go into the list
//! first, so that they can be chosen again.

use serde_json::Map;
use uuid::Uuid;

use super::account::{GitAccount, LONGEST_LABEL, SignsIn, check_person, on_one_line};
use super::failure::GitAccountFailure;
use super::kept::{Kept, MOST_ACCOUNTS};

/// Where a mailbox says nothing of whose work it is for. The page's form reads the same file.
const SHARED_MAIL_HOSTS: &str =
    include_str!("../../../../../src/features/git-accounts/model/shared-mail-hosts.json");

#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct EarlierName {
    pub(crate) name: String,
    pub(crate) email: String,
}

/// The account of the list that has the earlier name and email.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct KeptName {
    pub(crate) label: String,
    /// Its id, where this choice put it there.
    pub(crate) added: Option<Uuid>,
}

/// What becomes of the name and email a repository has before a choice.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Earlier {
    /// Nothing that does not stand elsewhere too.
    Same,
    /// An account of the list has both, or gets them.
    OnTheList(EarlierName),
    /// The list may not have it, so that only the way back of the choice brings it again.
    OnlyByUndo,
}

impl EarlierName {
    /// Whether both could be typed into the form of an account.
    pub(crate) fn may_be_listed(&self) -> bool {
        check_person(&self.name, &self.email).is_ok()
    }

    pub(crate) fn is_of(&self, account: &GitAccount) -> bool {
        account.name == self.name && account.email == self.email
    }

    /// Refused where the list has no room: the choice then writes nothing.
    pub(crate) fn check_room(&self, kept: &Kept) -> Result<(), GitAccountFailure> {
        let is_there = kept.accounts.iter().any(|account| self.is_of(account));
        if is_there || kept.accounts.len() < MOST_ACCOUNTS {
            Ok(())
        } else {
            Err(GitAccountFailure::NoRoomForEarlierName)
        }
    }

    /// Adds it unless an account has both already, as after an Atlas that stopped on the way.
    pub(crate) fn keep_in(&self, kept: &mut Kept) -> Result<KeptName, GitAccountFailure> {
        if let Some(account) = kept.accounts.iter().find(|account| self.is_of(account)) {
            return Ok(KeptName {
                label: account.label.clone(),
                added: None,
            });
        }
        self.check_room(kept)?;
        let account = GitAccount {
            id: Uuid::new_v4(),
            label: self.free_label(kept),
            name: self.name.clone(),
            email: self.email.clone(),
            signs_in: SignsIn::Computer,
            from_repository: true,
            later: Map::new(),
        };
        let named = KeptName {
            label: account.label.clone(),
            added: Some(account.id),
        };
        kept.accounts.push(account);
        Ok(named)
    }

    /// By the rule of the page's form (`labelFromEmail`), or the name where the email has no domain.
    fn label(&self) -> String {
        let (person, domain) = self.email.trim().split_once('@').unwrap_or_default();
        let shared: Vec<&str> = serde_json::from_str(SHARED_MAIL_HOSTS).unwrap_or_default();
        let label = if shared.contains(&domain.to_lowercase().as_str()) {
            person.to_string()
        } else {
            let word = domain.split('.').next().unwrap_or_default();
            let mut letters = word.chars();
            let first = letters.next().into_iter().flat_map(char::to_uppercase);
            first.chain(letters).collect()
        };
        let label = on_one_line(&label);
        if label.is_empty() {
            on_one_line(&self.name)
        } else {
            label
        }
    }

    fn free_label(&self, kept: &Kept) -> String {
        let label = self.label();
        let with = |end: &str| -> String {
            let room = LONGEST_LABEL - end.chars().count();
            label.chars().take(room).chain(end.chars()).collect()
        };
        let is_free = |label: &String| {
            let mut accounts = kept.accounts.iter();
            !accounts.any(|account| account.label.to_lowercase() == label.to_lowercase())
        };
        let first = with("");
        if is_free(&first) {
            return first;
        }
        let mut numbered = (2..=MOST_ACCOUNTS + 1).map(|number| with(&format!(" {number}")));
        numbered.find(is_free).unwrap_or(first)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn label(name: &str, email: &str) -> String {
        let (name, email) = (name.to_string(), email.to_string());
        EarlierName { name, email }.label()
    }

    #[test]
    fn it_is_named_as_the_form_names_an_account() {
        assert_eq!(label("Kim", "kim@work.example"), "Work");
        assert_eq!(label("Kim", "kim.dev@Gmail.com"), "kim.dev");
        assert_eq!(label("Kim Dev", "kim"), "Kim Dev");
        assert_eq!(label("Kim", "kim@\u{e9}cole.example"), "\u{c9}cole");
    }
}
