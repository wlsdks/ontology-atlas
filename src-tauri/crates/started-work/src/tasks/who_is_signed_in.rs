//! Asked before each start on an account of the list: whose account opens. The program that is about to
//! start says it itself, called the same way and in the folder it is to work in, as a script on the search path may
//! go by the folder. Only a yes starts it; what cannot be told is never taken for one.
//!
//! The tool does not name a key that a project's own settings give it, so a yes says which sign-in it
//! opens with and not who pays.

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

use agent_accounts::{Account, AccountId, Refusal as AccountRefusal, SignedIn};
use terminal_host::{Answered, Question, SignIn};

use super::{StartedWork, Uuid};
use crate::answers::{AccountCheck, UnopenedAgent};

/// How long a start waits for the answer. A shell may read its startup files for many seconds, and the
/// person can end the wait.
const LONGEST_CHECK: Duration = Duration::from_secs(30);
/// How soon a wait that the person ended is over.
const LOOKS_FOR_AN_END: Duration = Duration::from_millis(100);

/// What the tool's answer means for the list of accounts.
pub fn signed_in(answer: Option<&Answered>) -> SignedIn {
    match answer {
        Some(Answered::Program { sign_in, .. }) => match sign_in {
            SignIn::SignedIn { address } => SignedIn::As(address.clone()),
            SignIn::SignedOut => SignedIn::Nobody,
            SignIn::ShellDecides { .. } => SignedIn::AsTheShellDecides,
            SignIn::Key { .. } | SignIn::NotAsked | SignIn::Unclear => SignedIn::Unknown,
        },
        _ => SignedIn::Unknown,
    }
}

/// Which sign-in an agent opens with.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum OpensWith {
    TheAccount,
    /// Nobody was signed in. Whoever signs in in the terminal may be someone else, so nothing that is told
    /// there is the account's.
    ASignInToCome,
}

/// Whether what the tool said lets an agent on the account with the address `listed` start.
fn may_start(
    listed: Option<&String>,
    answer: Option<&Answered>,
) -> Result<OpensWith, AccountRefusal> {
    let (version, sign_in) = match answer {
        None | Some(Answered::NotSupportedHere | Answered::NoShell) => {
            return Err(AccountRefusal::NotKnown);
        }
        Some(Answered::NoProgram) => return Err(AccountRefusal::NoProgram),
        Some(Answered::Program {
            version, sign_in, ..
        }) => (version, sign_in),
    };
    let other = |now: Option<&String>| AccountRefusal::OtherAccount {
        listed: listed.cloned(),
        now: now.cloned(),
    };
    Err(match sign_in {
        // The person signs in there, and the list hears of it.
        SignIn::SignedOut => return Ok(OpensWith::ASignInToCome),
        SignIn::SignedIn { address } if listed.is_none() || address.as_ref() == listed => {
            return Ok(OpensWith::TheAccount);
        }
        SignIn::SignedIn { address } => other(address.as_ref()),
        SignIn::ShellDecides { address: Some(now) } if Some(now) != listed => other(Some(now)),
        SignIn::ShellDecides { .. } => AccountRefusal::ShellDecides,
        SignIn::Key { name } => AccountRefusal::KeyUsed { name: name.clone() },
        SignIn::NotAsked if version.is_some() => AccountRefusal::TooOld,
        SignIn::NotAsked | SignIn::Unclear => AccountRefusal::NotKnown,
    })
}

/// What the program sends with where it opens now.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OpensBy {
    ASignIn,
    AKey,
}

impl StartedWork {
    /// What an agent in `folder` would open with, for who goes on with what was said before. Of the terminal's
    /// own account a key counts too; a shell that decides, and nobody signed in, are refusals.
    pub fn opens_by(&self, account: AccountId, folder: &Path) -> Result<OpensBy, AccountRefusal> {
        let account = self.accounts.to_open(account)?;
        let question = Question {
            tool: self.settings.program,
            account: account.as_ref().map(|own| OsString::from(&own.folder)),
            folder: Some(folder.to_path_buf()),
        };
        let answer = self.ask_anew(&question, LONGEST_CHECK, || self.held().is_over);
        let listed = account.as_ref().and_then(|own| own.address.as_ref());
        match may_start(listed, answer.as_ref()) {
            Ok(OpensWith::TheAccount) => Ok(OpensBy::ASignIn),
            Ok(OpensWith::ASignInToCome) => Err(AccountRefusal::NotSignedIn),
            Err(AccountRefusal::KeyUsed { .. }) if account.is_none() => Ok(OpensBy::AKey),
            Err(why) => Err(why),
        }
    }

    /// Its caller is opening the task's agent. The terminal's own account is whichever the shell opens, so
    /// nothing is asked about it.
    pub(super) fn check_who_is_signed_in(&self, id: Uuid) -> Result<OpensWith, UnopenedAgent> {
        let asked = {
            let mut held = self.held();
            let task = held.find(id).ok_or(UnopenedAgent::Ended)?;
            let asked = task.account.clone().map(|own| (own, task.folder.clone()));
            task.account_check = asked.as_ref().map(|_| AccountCheck::Running);
            asked
        };
        let Some((account, folder)) = asked else {
            return Ok(OpensWith::TheAccount);
        };
        let is_broken_off = || self.held().is_broken_off(id);
        let checked = self.is_on_its_account(&account, folder, is_broken_off);
        let checked = checked
            .ok_or(UnopenedAgent::Ended)
            .and_then(|checked| checked.map_err(|why| UnopenedAgent::Account { why }));
        if let Some(task) = self.held().find(id) {
            task.account_check = match &checked {
                Err(UnopenedAgent::Account { why }) => {
                    Some(AccountCheck::Refused { why: why.clone() })
                }
                _ => None,
            };
        }
        checked
    }

    /// `None` where the wait was broken off.
    pub(super) fn is_on_its_account(
        &self,
        account: &Account,
        folder: PathBuf,
        is_broken_off: impl Fn() -> bool,
    ) -> Option<Result<OpensWith, AccountRefusal>> {
        let question = Question {
            tool: self.settings.program,
            account: Some(OsString::from(&account.folder)),
            folder: Some(folder),
        };
        let answer = self.ask_anew(&question, LONGEST_CHECK, &is_broken_off);
        if is_broken_off() {
            return None;
        }
        let own = AccountId::Own(account.id);
        let signed_in = signed_in(answer.as_ref());
        // What a script opens in this one folder says nothing of the account everywhere else.
        if !matches!(signed_in, SignedIn::AsTheShellDecides | SignedIn::Unknown) {
            // A list that cannot be written says so where it is listed.
            let _ = self.accounts.told(own, &signed_in);
        }
        Some(may_start(account.address.as_ref(), answer.as_ref()))
    }

    /// For a press that waits. `None` once `patience` is over or `is_over` says so.
    pub(super) fn ask_anew(
        &self,
        question: &Question,
        patience: Duration,
        is_over: impl Fn() -> bool,
    ) -> Option<Answered> {
        // Never one from before: somebody may have signed in since, or set the program up.
        self.sign_ins.forget_answered(question);
        let until = Instant::now() + patience;
        while !is_over() {
            self.sign_ins.go_past_a_held_one(question);
            let answer = self.sign_ins.ask(question, LOOKS_FOR_AN_END);
            if answer.is_some() || Instant::now() >= until {
                return answer;
            }
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_yes_starts_a_task() {
        let sam = "sam@x".to_owned();
        let kim = Some("kim@x".to_owned());
        let listed = Some(sam.clone());
        let program = |sign_in, version: Option<&str>| {
            Some(Answered::Program {
                path: None,
                version: version.map(Into::into),
                sign_in,
            })
        };
        let says = |sign_in| program(sign_in, Some("2.1.358"));
        let as_sam = || SignIn::SignedIn {
            address: Some(sam.clone()),
        };
        let other = |now: Option<String>| AccountRefusal::OtherAccount {
            listed: Some(sam.clone()),
            now,
        };
        let unknown = AccountRefusal::NotKnown;
        let name = Some("ANTHROPIC_API_KEY".to_owned());
        let cases = [
            (says(as_sam()), None),
            (says(SignIn::SignedOut), None),
            (
                says(SignIn::SignedIn {
                    address: kim.clone(),
                }),
                Some(other(kim.clone())),
            ),
            (says(SignIn::SignedIn { address: None }), Some(other(None))),
            (
                says(SignIn::ShellDecides {
                    address: kim.clone(),
                }),
                Some(other(kim)),
            ),
            (
                says(SignIn::ShellDecides {
                    address: listed.clone(),
                }),
                Some(AccountRefusal::ShellDecides),
            ),
            (
                says(SignIn::Key { name: name.clone() }),
                Some(AccountRefusal::KeyUsed { name }),
            ),
            (says(SignIn::NotAsked), Some(AccountRefusal::TooOld)),
            (program(SignIn::NotAsked, None), Some(unknown.clone())),
            (says(SignIn::Unclear), Some(unknown.clone())),
            (Some(Answered::NoProgram), Some(AccountRefusal::NoProgram)),
            (Some(Answered::NoShell), Some(unknown.clone())),
            (None, Some(unknown)),
        ];
        for (answer, refused) in cases {
            let told = may_start(listed.as_ref(), answer.as_ref());
            assert_eq!(told.err(), refused, "{answer:?}");
        }
        let nobody = may_start(listed.as_ref(), says(SignIn::SignedOut).as_ref());
        assert_eq!(nobody, Ok(OpensWith::ASignInToCome));
        // The first address an account without one gets is its own.
        assert_eq!(
            may_start(None, says(as_sam()).as_ref()),
            Ok(OpensWith::TheAccount)
        );
    }
}
