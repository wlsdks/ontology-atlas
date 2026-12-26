//! What Atlas says of a call of a panel's agent before it goes, and what it keeps of a turn so that it can be
//! undone.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use agent_talk::{PersonsWords, TurnLimit, WhyHeldBack, WriteNote};
use confined_files::{is_within, segments_below, where_it_leads};
use terminal_host::{
    CallToJudge, Goes, Judged, JudgesCalls, KeepsTurns, LeftText, MayWrite, Stands,
};
use turn_judge::{CallDoes, OpenedFolders, TalkCall, TalkRuling};
use uuid::Uuid;

use crate::ReadsCalls;
use crate::acp::session::fix_scope::{PlaceOfFix, inside_fix_roots};
use crate::claude_calls::{removes_or_moves, text_after, written_file};
use crate::organization::agent_write::{AgentWrite, judge_agent_write};
use crate::turn_keeper::{ReceiptsFile, TextThere, text_there};
use crate::workarounds::CommandsHere;

use super::operations::{TalkOpenInput, TalkRun};
use super::panel_keeps::Keeps;
use super::panel_run::PlaceOfRun;
use super::round_judge::RoundRules;

pub(super) struct JudgeOfPanel {
    calls: &'static dyn ReadsCalls,
    opened: OpenedFolders,
    /// The same and the one it runs in, where they are on the disk.
    places: Vec<PathBuf>,
    /// The folder it runs in.
    runs_in: PathBuf,
    atlas_server: Option<String>,
    /// The folder whose notes the run works on. `None` for a fix, whose folder is thrown away or taken whole.
    notes: Option<NotesOf>,
    fix: Option<PlaceOfFix>,
    round: Option<RoundRules>,
}

pub(super) struct NotesOf {
    folder: String,
    conversation: Uuid,
    /// Whoever keeps the turns takes it.
    receipts: Mutex<Option<ReceiptsFile>>,
}

impl NotesOf {
    pub(super) fn of(
        asked: &TalkOpenInput,
        conversation: Uuid,
        receipts: Option<ReceiptsFile>,
    ) -> Option<Self> {
        matches!(asked.run, TalkRun::InTheFolder {}).then(|| Self {
            folder: asked.folder.as_named().to_owned(),
            conversation,
            receipts: Mutex::new(receipts),
        })
    }
}

impl JudgeOfPanel {
    /// `None` for a run that has no tool.
    pub(super) fn of(
        calls: &'static dyn ReadsCalls,
        asked: &TalkOpenInput,
        place: &PlaceOfRun,
        code: Option<&str>,
        atlas_server: Option<&str>,
        notes: Option<NotesOf>,
    ) -> Option<Self> {
        let folder = asked.folder.as_named();
        let runs_in = place.folder();
        if matches!(asked.run, TalkRun::WithoutTools {}) {
            return None;
        }
        Some(Self {
            calls,
            opened: OpenedFolders::new(folder, code),
            places: [Path::new(folder), runs_in]
                .into_iter()
                .chain(code.map(Path::new))
                .filter_map(where_it_leads)
                .collect(),
            runs_in: runs_in.to_owned(),
            atlas_server: atlas_server.map(|server| calls.in_a_tool(server).into_owned()),
            notes,
            fix: place.fix().cloned(),
            round: match asked.run {
                TalkRun::OfARound { may_change } => Some(RoundRules {
                    vault: folder.to_owned(),
                    may_change,
                    code: code.map(PathBuf::from),
                    connectors: {
                        let handed = asked.connectors.as_slice().iter();
                        handed.map(|one| one.name.as_str().to_owned()).collect()
                    },
                }),
                _ => None,
            },
        })
    }

    fn does(&self, call: &CallToJudge<'_>, file: Option<&WrittenFile>) -> CallDoes {
        let is_ours = file.is_none_or(|file| {
            let mut places = self.places.iter();
            let lands = file.lands.as_deref();
            lands.is_none_or(|lands| places.any(|place| is_within(place, lands)))
        });
        match self.calls.does(call.tool, call.input, call.mode) {
            CallDoes::WritesItsPlan if is_ours => CallDoes::Writes,
            does => does,
        }
    }

    /// What a fix may do without a question, and what it asks for where no sandbox holds its commands.
    fn goes_of_the_fix(
        &self,
        call: &CallToJudge<'_>,
        does: CallDoes,
        file: Option<&WrittenFile>,
    ) -> Option<Goes> {
        let fix = self.fix.as_ref()?;
        if does == CallDoes::Runs && fix.commands == CommandsHere::EachAsks {
            return Some(Goes::OnlyAsked);
        }
        let file = file?.file.to_str();
        let is_its_own = inside_fix_roots(std::slice::from_ref(&fix.folder), file);
        (does == CallDoes::Writes && call.mode != Some("plan") && is_its_own)
            .then_some(Goes::Unasked)
    }

    /// Whether it may take away a source that quotes are checked against. They may have come since the run began,
    /// so they are looked for at each call.
    fn may_change_the_sources(
        &self,
        call: &CallToJudge<'_>,
        does: CallDoes,
        file: Option<&WrittenFile>,
    ) -> bool {
        let Some(notes) = &self.notes else {
            return false;
        };
        let sources = Path::new(&notes.folder).join(SOURCES);
        if !sources.is_dir() {
            return false;
        }
        let lands = file.and_then(|file| file.lands.as_deref());
        let sources = where_it_leads(&sources);
        lands
            .zip(sources)
            .is_some_and(|(lands, sources)| is_within(&sources, lands))
            || (does == CallDoes::Runs && removes_or_moves(call.input))
    }

    fn may_write(
        &self,
        call: &CallToJudge<'_>,
        does: CallDoes,
        file: Option<WrittenFile>,
    ) -> MayWrite {
        if matches!(does, CallDoes::Reads | CallDoes::WritesItsPlan) {
            return MayWrite::Nothing;
        }
        let lands = file.and_then(|file| file.lands);
        let vault = self.notes.as_ref();
        let vault = vault.and_then(|notes| where_it_leads(Path::new(&notes.folder)));
        match lands.zip(vault) {
            None => match does {
                CallDoes::Runs => MayWrite::WhatACommandChanges,
                _ if self.is_a_tool_of_the_map(call) => MayWrite::WhatItsReceiptsSay,
                _ => MayWrite::WhatNobodyTells,
            },
            Some((lands, vault)) => {
                segments_below(&vault, &lands).map_or(MayWrite::Nothing, |names| {
                    let path = names.join("/");
                    let stands = match text_there(&vault, &path) {
                        TextThere::NoFile => Stands::NoFile,
                        TextThere::NotRead => Stands::NotRead,
                        TextThere::Text(text) => Stands::Text(LeftText(text.into())),
                    };
                    let now = match &stands {
                        Stands::Text(LeftText(text)) => Some(&**text),
                        Stands::NoFile | Stands::NotRead => None,
                    };
                    let leaves = text_after(call.tool, call.input, now);
                    let leaves = leaves.map(|text| LeftText(text.into()));
                    MayWrite::OneFile {
                        path,
                        stands,
                        leaves,
                    }
                })
            }
        }
    }

    fn is_a_tool_of_the_map(&self, call: &CallToJudge<'_>) -> bool {
        let ours = self.atlas_server.as_ref();
        ours.is_some_and(|server| call.tool.starts_with(&format!("mcp__{server}__")))
    }

    /// Of a write to a document in which only the person writes some words.
    fn guards(&self, call: &CallToJudge<'_>, file: Option<&WrittenFile>) -> Guarded {
        let (Some(notes), Some(WrittenFile { file, .. })) = (&self.notes, file) else {
            return Guarded::default();
        };
        let after = |now: Option<&str>| text_after(call.tool, call.input, now);
        match judge_agent_write(&notes.folder, file, after) {
            Ok(AgentWrite::OfAnotherPlace) => Guarded::default(),
            // Where nobody can tell what becomes of the person's words, the person decides.
            Ok(AgentWrite::NotTold { .. }) | Err(_) => Guarded {
                goes: Some(Goes::OnlyAsked),
                notes: Vec::new(),
            },
            Ok(AgentWrite::Judged { file, judgement }) => {
                let changed = judgement
                    .refused
                    .iter()
                    .find_map(|one| words_of(&one.code))
                    .map(|words| Goes::No(WhyHeldBack::PersonsWords { file, words }));
                let found = judgement.refused.into_iter().chain(judgement.set_aside);
                let notes = found.map(|one| WriteNote {
                    place: one.location,
                    code: one.code,
                    detail: one.detail,
                });
                Guarded {
                    goes: changed,
                    notes: notes.collect(),
                }
            }
        }
    }
}

const SOURCES: &str = "sources";

/// The one file a call is given to write.
struct WrittenFile {
    file: PathBuf,
    /// `None` where that cannot be told.
    lands: Option<PathBuf>,
}

impl WrittenFile {
    fn of(call: &CallToJudge<'_>, runs_in: &Path) -> Option<Self> {
        let file = written_file(call.tool, call.input)?;
        let file = call.folder.map_or(runs_in, Path::new).join(file);
        let lands = where_it_leads(&file);
        Some(Self { file, lands })
    }
}

#[derive(Default)]
struct Guarded {
    /// `None` where the words of the person stay as they are.
    goes: Option<Goes>,
    notes: Vec<WriteNote>,
}

fn words_of(code: &str) -> Option<PersonsWords> {
    match code {
        "ruling-changed" => Some(PersonsWords::Ruling),
        "reading-changed" => Some(PersonsWords::Reading),
        "mine-changed" => Some(PersonsWords::Mine),
        _ => None,
    }
}

impl JudgesCalls for JudgeOfPanel {
    fn judge(&self, call: &CallToJudge<'_>, limit: TurnLimit) -> Judged {
        let file = WrittenFile::of(call, &self.runs_in);
        let of_it = TalkCall {
            tool: call.tool,
            does: self.does(call, file.as_ref()),
            arguments: call.input,
            atlas_server: self.atlas_server.as_deref(),
            server_from: self.calls.server_from(call.server_from),
            asking: self.calls.asks(call.mode),
        };
        let does = of_it.does();
        if let Some(round) = &self.round {
            let ruling = of_it.ruling(TurnLimit::Follows, &self.opened);
            let lands = file.as_ref().and_then(|file| file.lands.as_deref());
            return Judged {
                goes: round.goes(call, &of_it, ruling, lands),
                notes: Vec::new(),
                may_write: MayWrite::Nothing,
            };
        }
        let with_the_sources_asked_for = |goes| match goes {
            Goes::AsTheProgramFinds | Goes::Unasked
                if self.may_change_the_sources(call, does, file.as_ref()) =>
            {
                Goes::OnlyAsked
            }
            goes => goes,
        };
        let goes = match of_it.ruling(limit, &self.opened) {
            TalkRuling::LeftToTheAgent => self
                .goes_of_the_fix(call, does, file.as_ref())
                .unwrap_or(Goes::AsTheProgramFinds),
            TalkRuling::Goes => Goes::Unasked,
            TalkRuling::Asks if self.calls.holds_by_itself(does) => Goes::AsTheProgramFinds,
            TalkRuling::Asks => Goes::OnlyAsked,
            TalkRuling::HeldBack(why) => {
                return Judged {
                    goes: Goes::No(why),
                    notes: Vec::new(),
                    may_write: self.may_write(call, does, file),
                };
            }
        };
        let guarded = self.guards(call, file.as_ref());
        Judged {
            goes: guarded
                .goes
                .unwrap_or_else(|| with_the_sources_asked_for(goes)),
            notes: guarded.notes,
            may_write: self.may_write(call, does, file),
        }
    }

    fn keeps_turns(&self) -> Option<Box<dyn KeepsTurns>> {
        let notes = self.notes.as_ref()?;
        let receipts = notes.receipts.lock();
        let receipts = receipts.unwrap_or_else(PoisonError::into_inner).take();
        let conversation = notes.conversation.to_string();
        Some(Box::new(Keeps::new(
            notes.folder.clone(),
            conversation,
            receipts,
        )))
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "panel_judge_tests.rs"]
mod tests;

#[cfg(all(test, target_os = "macos"))]
#[path = "panel_judge_codex_tests.rs"]
mod codex_tests;
