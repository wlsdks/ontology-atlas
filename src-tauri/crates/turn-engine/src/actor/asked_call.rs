//! What a question is about, as the judge and a person are told of it. It is put to the judge here and
//! nowhere else, so an answer is checked against the very question it was judged as.

use agent_programs::{AskedFor, Stated};
use agent_protocol::{OptionKind, ToolKind};
use turn_judge::{Call, HostedCall, Mandate, Offered, Question, Request, Review, ToolName};

use super::host::HeldIn;
use crate::conversation::{Asked, CallDoes, Subject};
use crate::protocol::question::Question as Received;

/// The arguments of the Atlas server that name a concept, the subject of the call first.
const CONCEPT_ARGUMENTS: [&str; 8] = [
    "slug",
    "from",
    "to",
    "oldSlug",
    "newSlug",
    "fromSlug",
    "intoSlug",
    "targetSlug",
];

impl HeldIn {
    /// Has `ask` ask with what the program stated. `None` for a question nobody can read, which only a
    /// person may allow.
    pub(super) fn put<T>(
        &self,
        question: &Received,
        ask: impl FnOnce(&Request<'_>) -> T,
    ) -> Option<T> {
        let AskedFor::Stated(stated) = &question.asking else {
            return None;
        };
        let options: Vec<_> = stated
            .options
            .iter()
            .map(|option| Offered {
                id: option.id.as_str(),
                kind: judged_kind(&option.kind),
            })
            .collect();
        let listed: Vec<_> = stated.listed.iter().map(String::as_str).collect();
        let shown = stated.shown();
        let tool = stated.tool.as_ref();
        let is_verified = tool.is_some_and(|tool| tool.named_in.is_verified());
        Some(ask(&Request {
            question: Question::OfAProgram {
                asked: turn_judge::Asked {
                    id: question.id.text(),
                    shown: &shown,
                },
                options: &options,
            },
            call: Call::Hosted(HostedCall {
                tool: tool.map(|tool| tool.name.as_str()),
                name_is: if is_verified {
                    ToolName::Verified
                } else {
                    ToolName::Stated
                },
                kind: stated.kind.as_ref().map(ToolKind::as_str),
                review: self.review(stated),
                path: stated.path.as_deref(),
                listed: &listed,
                arguments: &stated.arguments,
                atlas_server: self.atlas_server.as_deref(),
            }),
        }))
    }

    fn review(&self, stated: &Stated) -> Review {
        let tool = stated.tool.as_ref().map(|tool| tool.name.as_str());
        Review::of(tool, self.atlas_server.as_deref())
    }

    fn atlas_tool<'a>(&self, stated: &'a Stated) -> Option<&'a str> {
        let tool = stated.tool.as_ref()?.name.as_str();
        turn_judge::atlas_tool(tool, self.atlas_server.as_deref()?)
    }

    /// Of a question nobody can read, the title and the most it may do.
    pub(super) fn tells(&self, asked: &Asked, mandate: Option<&Mandate>) -> (Subject, CallDoes) {
        match &asked.question.asking {
            AskedFor::Stated(stated) => (self.subject(stated, mandate), self.does(stated)),
            AskedFor::Unreadable => {
                let title = asked.question.request.title();
                (named(title.unwrap_or_default()), CallDoes::Runs)
            }
        }
    }

    fn subject(&self, stated: &Stated, mandate: Option<&Mandate>) -> Subject {
        let write = || self.atlas_tool(stated).map(str::to_string);
        if self.review(stated) == Review::OntologyWrite
            && let Some(target) = write()
        {
            let mut words = CONCEPT_ARGUMENTS
                .iter()
                .filter_map(|name| stated.arguments.get(*name)?.as_str());
            let concept = words.find(|word| !word.trim().is_empty());
            return Subject {
                target,
                concept: concept.map(str::to_string),
            };
        }
        if let Some(path) = &stated.path {
            let below = mandate.and_then(|mandate| mandate.names_in_the_vault(path));
            return named(below.unwrap_or_else(|| path.clone()));
        }
        let tool = || stated.tool.as_ref().map(|tool| tool.name.clone());
        named(stated.title.clone().or_else(tool).unwrap_or_default())
    }

    fn does(&self, stated: &Stated) -> CallDoes {
        if self.review(stated) == Review::OntologyWrite {
            return CallDoes::Writes;
        }
        if self.atlas_tool(stated).is_some() {
            return CallDoes::Reads;
        }
        match stated.kind {
            Some(ToolKind::Read | ToolKind::Search | ToolKind::Fetch) => CallDoes::Reads,
            Some(ToolKind::Edit | ToolKind::Delete | ToolKind::Move) => CallDoes::Writes,
            // Another mode may let more go than the one it leaves.
            _ => CallDoes::Runs,
        }
    }
}

const fn named(target: String) -> Subject {
    Subject {
        target,
        concept: None,
    }
}

const fn judged_kind(kind: &OptionKind) -> turn_judge::OptionKind {
    match kind {
        OptionKind::AllowOnce => turn_judge::OptionKind::AllowOnce,
        OptionKind::AllowAlways => turn_judge::OptionKind::AllowAlways,
        OptionKind::RejectOnce => turn_judge::OptionKind::RejectOnce,
        OptionKind::RejectAlways => turn_judge::OptionKind::RejectAlways,
        OptionKind::Unknown(_) => turn_judge::OptionKind::Other,
    }
}
