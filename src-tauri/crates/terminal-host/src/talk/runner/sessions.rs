//! Under which name another run can go on with the conversation, and whether this one began at all.

use agent_talk::program::NamedSession;
use agent_talk::{KeptSession, Said, SaidAt, WhyNotBegun};

use super::Runner;
use crate::ruled_line::{NO_PROGRAM, WRAPPED};
use crate::talk::steps::Begins;

/// The conversation as the program last named it. It may name another that nothing was said in, as after
/// `/clear`.
#[derive(Default)]
pub(super) struct Session {
    named_at: Option<SaidAt>,
    kept: Option<KeptSession>,
    holds_words: bool,
    told: Option<KeptSession>,
}

impl Runner {
    /// A report that comes late may name the conversation before.
    pub(super) fn named_session(&mut self, at: SaidAt, named: Option<NamedSession>) {
        let session = &mut self.session;
        let Some(named) = named.filter(|_| session.named_at <= Some(at)) else {
            return;
        };
        session.named_at = Some(at);
        let before = session.kept.replace(named.kept);
        let name = |kept: &Option<KeptSession>| kept.as_ref().map(|kept| kept.name.clone());
        if name(&before) != name(&session.kept) {
            session.holds_words = false;
        }
        session.holds_words |= named.holds_words;
        let goes_on_as = session.kept.clone().filter(|_| session.holds_words);
        if session.told != goes_on_as {
            session.told.clone_from(&goes_on_as);
            let session = goes_on_as;
            self.say(at, Said::GoesOnAs { session });
        }
    }

    /// The program ended. Said once, and only of a run that nothing was heard of.
    pub(in crate::talk) fn not_begun(&mut self, at: SaidAt, left_with: Option<u8>) {
        let Some(begins) = self.run.begins.take() else {
            return;
        };
        let why = match (left_with, begins) {
            (Some(NO_PROGRAM), _) => WhyNotBegun::NoProgram,
            (Some(WRAPPED), _) => WhyNotBegun::Wrapped,
            (_, Begins::Anew) => WhyNotBegun::EndedAtOnce,
            (_, Begins::GoesOn) => WhyNotBegun::DidNotGoOn,
        };
        self.say(at, Said::NotBegun { why });
    }
}
