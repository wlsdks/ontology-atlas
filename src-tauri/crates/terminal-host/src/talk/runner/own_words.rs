//! The message that was sent from Atlas, from its first letter in the terminal to where the agent says it
//! back.

use agent_talk::program::TalkProgram;
use agent_talk::{ItemKey, Said, SaidAt, Sending};

use super::Runner;
use crate::sending::{is_the_command, squeezed};
use crate::talk::drawn_line::reads_as;

/// The newest message that was sent from Atlas, until the agent says it back.
pub(super) struct OwnWords {
    of: ItemKey,
    text: String,
    is_left_standing: bool,
}

impl OwnWords {
    pub(super) fn reads(&self, program: &dyn TalkProgram, prompt: &str) -> bool {
        reads_as(program, &squeezed(prompt), &self.text) || is_the_command(prompt, &self.text)
    }
}

impl Runner {
    /// Of the message `of` that was sent from Atlas.
    pub(in crate::talk) fn sending(&mut self, at: SaidAt, of: ItemKey, became: Sending) {
        if let Sending::Types { text } = &became {
            self.own_words = Some(OwnWords {
                of: of.clone(),
                text: text.clone(),
                is_left_standing: false,
            });
        }
        let own = self.own_words.as_mut().filter(|own| own.of == of);
        // One that was said back is heard of no more.
        let Some(own) = own else {
            return;
        };
        own.is_left_standing = matches!(became, Sending::NotEntered { .. });
        self.say(at, Said::Sending { of, became });
    }

    /// The input line holds nothing now, so no words of ours are left there.
    pub(in crate::talk) fn line_is_clear(&mut self, at: SaidAt) {
        if let Some(own) = self.own_words.take_if(|own| own.is_left_standing) {
            let became = Sending::LineIsClear;
            self.say(at, Said::Sending { of: own.of, became });
        }
    }

    pub(in crate::talk) fn leaves_words_standing(&self) -> bool {
        self.own_words
            .as_ref()
            .is_some_and(|own| own.is_left_standing)
    }

    pub(in crate::talk) fn stop_asked(&mut self, at: SaidAt) {
        self.say(at, Said::StopAsked);
    }

    pub(super) fn said_back(&mut self, at: SaidAt, own: OwnWords, line: ItemKey) {
        let became = Sending::SaidBack { line };
        self.say(at, Said::Sending { of: own.of, became });
    }
}
