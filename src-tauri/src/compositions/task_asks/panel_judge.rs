//! What Atlas says of a call of a panel's agent before it goes, and what it keeps of a turn so that it can be
//! undone.

use std::cell::{Cell, RefCell};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, PoisonError};

use agent_talk::{PersonsWords, TurnLimit, WhyHeldBack, WriteNote};
use confined_files::{
    folded_name, is_within, real_path, recorded_home_folder, segments_below, where_it_leads,
};
use machine_calls::process_key::ProcessKey;
use terminal_host::{
    CallLetGo, CallToJudge, FileToWrite, Goes, Judged, JudgesCalls, KeepsTurns, Leaves, LeftText,
    MayWrite, OfATurn, Stands, StoodUntilThen,
};
use turn_judge::{AgentAsks, CallDoes, OpenedFolders, REGISTERED_SERVER, TalkCall, TalkRuling};
use uuid::Uuid;

use crate::claude_calls::removes_or_moves;
use crate::command_changes::{ChangedPart, ChangedPlace, changed_places};
use crate::organization::agent_write::{AgentWrite, PlaceOfJobs, RULES_DIR, judge_agent_write};
use crate::turn_keeper::{ReceiptsFile, TextThere, text_there};
use crate::vault::FoldersInUse;
use crate::workarounds::CommandsHere;
use crate::workarounds::fix_folders::{PlaceOfFix, inside_fix_roots};
use crate::{FilesOfACall, Over, ReadsCalls, TextOf};

use super::operations::{TalkOpenInput, TalkRun};
use super::panel_hand::PanelHand;
use super::panel_keeps::Keeps;
use super::panel_run::PlaceOfRun;
use super::round_judge::RoundRules;

pub(super) struct JudgeOfPanel {
    /// The folder the person opened.
    vault: String,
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
    hand: Option<PanelHand>,
    in_use: FoldersInUse,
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
    #[expect(
        clippy::too_many_arguments,
        reason = "what one opening decided, each of another kind"
    )]
    pub(super) fn of(
        calls: &'static dyn ReadsCalls,
        asked: &TalkOpenInput,
        place: &PlaceOfRun,
        code: Option<&str>,
        atlas_server: Option<&str>,
        notes: Option<NotesOf>,
        hand: Option<PanelHand>,
        in_use: FoldersInUse,
    ) -> Option<Self> {
        let folder = asked.folder.as_named();
        let runs_in = place.folder();
        if matches!(asked.run, TalkRun::WithoutTools {}) {
            return None;
        }
        Some(Self {
            vault: folder.to_owned(),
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
            hand,
            in_use,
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

    fn does(&self, call: &CallToJudge<'_>, files: &[WrittenFile]) -> CallDoes {
        let is_ours = files.iter().all(|file| {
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
        files: &[WrittenFile],
    ) -> Option<Goes> {
        let fix = self.fix.as_ref()?;
        if does == CallDoes::Runs && fix.commands == CommandsHere::EachAsks {
            return Some(Goes::OnlyAsked);
        }
        let is_inside = |file: &WrittenFile| {
            inside_fix_roots(std::slice::from_ref(&fix.folder), file.file.to_str())
        };
        let is_its_own = !files.is_empty() && files.iter().all(is_inside);
        (does == CallDoes::Writes && call.mode != Some("plan") && is_its_own)
            .then_some(Goes::Unasked)
    }

    /// Whether it may take away a source that quotes are checked against. They may have come since the run began,
    /// so they are looked for at each call.
    fn may_change_the_sources(
        &self,
        call: &CallToJudge<'_>,
        does: CallDoes,
        files: &[WrittenFile],
    ) -> bool {
        let Some(notes) = &self.notes else {
            return false;
        };
        let sources = Path::new(&notes.folder).join(SOURCES);
        if !sources.is_dir() {
            return false;
        }
        let mut lands = files.iter().filter_map(|file| file.lands.as_deref());
        where_it_leads(&sources)
            .is_some_and(|sources| lands.any(|lands| is_within(&sources, lands)))
            || (does == CallDoes::Runs && removes_or_moves(call.input))
    }

    fn may_write(
        &self,
        call: &CallToJudge<'_>,
        does: CallDoes,
        files: Vec<WrittenFile>,
    ) -> MayWrite {
        if matches!(does, CallDoes::Reads | CallDoes::WritesItsPlan) {
            return MayWrite::Nothing;
        }
        let is_told = !files.is_empty() && files.iter().all(|file| file.lands.is_some());
        if !is_told || self.notes.is_none() {
            return match does {
                CallDoes::Runs => MayWrite::WhatACommandChanges,
                _ if self.is_a_tool_of_the_map(call) => MayWrite::WhatItsReceiptsSay,
                _ => MayWrite::WhatNobodyTells,
            };
        }
        let paths: BTreeMap<String, Option<String>> = files
            .iter()
            .map(|file| (file.named.clone(), file.below.clone()))
            .collect();
        let mut kept = BTreeMap::<String, FileToWrite>::new();
        for file in files {
            let Some(path) = file.below else {
                continue;
            };
            let stood_until_then = match file.over {
                Over::WhatItRead => StoodUntilThen::Surely,
                Over::WhateverStood if file.stands == Stands::NoFile => StoodUntilThen::Surely,
                Over::WhateverStood => StoodUntilThen::NotKnown,
                Over::WentTo(named) => match paths.get(&named) {
                    Some(Some(path)) => StoodUntilThen::IfItWentTo(path.clone()),
                    Some(None) | None => StoodUntilThen::NotKnown,
                },
            };
            let place = folded_name(&path);
            let writes = FileToWrite {
                path,
                stands: file.stands,
                leaves: file.leaves,
                stood_until_then,
            };
            // Two of its names may lead to one file. What the first one leaves proves nothing then, as the disk
            // holds another text.
            kept.entry(place).or_insert(writes);
        }
        if kept.is_empty() {
            return MayWrite::Nothing;
        }
        MayWrite::Files(kept.into_values().collect())
    }

    fn is_a_tool_of_the_map(&self, call: &CallToJudge<'_>) -> bool {
        let ours = self.atlas_server.as_ref();
        ours.is_some_and(|server| call.tool.starts_with(&format!("mcp__{server}__")))
    }

    /// The jobs of the opened folder, and of the copy of it that a fix works in.
    fn jobs(&self) -> Vec<PlaceOfJobs> {
        let vault = Path::new(&self.vault);
        let mut all: Vec<PlaceOfJobs> = PlaceOfJobs::of(vault).into_iter().collect();
        let Some(fix) = &self.fix else {
            return all;
        };
        let below = real_path(vault).ok().and_then(|vault| {
            let top = repository_around(&vault)?;
            Some(vault.strip_prefix(&top).ok()?.to_owned())
        });
        let copy = below.filter(|_| !all.is_empty());
        all.extend(copy.and_then(|below| PlaceOfJobs::in_a_copy(&fix.folder.join(below))));
        all.extend(PlaceOfJobs::of(&fix.folder));
        all
    }

    /// The job a call would change. Only the person writes those, so nobody is asked whether it may.
    fn taught_job(
        &self,
        call: &CallToJudge<'_>,
        does: CallDoes,
        files: &[WrittenFile],
    ) -> Option<String> {
        if files.is_empty() && does != CallDoes::Runs {
            return None;
        }
        let jobs = self.jobs();
        let mut lands = files
            .iter()
            .flat_map(|file| jobs.iter().filter_map(|jobs| jobs.lands(&file.file)));
        lands.next().or_else(|| {
            let changed = if does == CallDoes::Runs && !jobs.is_empty() {
                changed_places(call.tool, call.input)
            } else {
                Vec::new()
            };
            let from = call.folder.map_or(&*self.runs_in, Path::new);
            let mut changed = changed
                .iter()
                .flat_map(|place| jobs.iter().filter_map(|jobs| job_of(jobs, from, place)));
            changed.next()
        })
    }

    /// Of a write to documents in which only the person writes some words.
    fn guards(&self, call: &CallToJudge<'_>, written: &Written) -> Guarded {
        let Some(notes) = &self.notes else {
            return Guarded::default();
        };
        let mut all = Guarded {
            goes: written.files_are_not_told.then_some(Goes::OnlyAsked),
            notes: Vec::new(),
        };
        for file in &written.files {
            let guarded = self.guards_file(call, notes, file);
            let is_refused = matches!(guarded.goes, Some(Goes::No(_)));
            if is_refused || all.goes.is_none() {
                all.goes = guarded.goes;
            }
            all.notes.extend(guarded.notes);
        }
        all
    }

    fn guards_file(&self, call: &CallToJudge<'_>, notes: &NotesOf, file: &WrittenFile) -> Guarded {
        let is_not_told = Cell::new(false);
        let after = |now: Option<&str>| {
            let now = now.map_or(TextOf::NoFile, |now| TextOf::Text(now.to_owned()));
            let left = self.calls.files(call.tool, call.input, &|named| {
                if named == file.named {
                    now.clone()
                } else {
                    self.reads(call, named).text()
                }
            });
            let FilesOfACall::These(files) = left else {
                return None;
            };
            let left = files.into_iter().find(|left| left.file == file.named)?;
            match left.leaves {
                TextOf::Text(text) => Some(text),
                TextOf::NoFile => None,
                TextOf::NotKnown => {
                    is_not_told.set(file.over == Over::WhateverStood);
                    None
                }
            }
        };
        match judge_agent_write(&notes.folder, &file.file, after) {
            Ok(AgentWrite::OfATaughtJob { file }) => Guarded {
                goes: Some(Goes::No(of_a_taught_job(file))),
                notes: Vec::new(),
            },
            Ok(AgentWrite::OfAnotherPlace) if !is_not_told.get() => Guarded::default(),
            // Where nobody can tell what becomes of the person's words, the person decides.
            Ok(AgentWrite::OfAnotherPlace | AgentWrite::NotTold { .. }) | Err(_) => Guarded {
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

    fn reads(&self, call: &CallToJudge<'_>, named: &str) -> PlaceOfAFile {
        let file = call.folder.map_or(&*self.runs_in, Path::new).join(named);
        let lands = where_it_leads(&file);
        let vault = self.notes.as_ref();
        let vault = vault.and_then(|notes| where_it_leads(Path::new(&notes.folder)));
        let below = lands.as_deref().zip(vault.as_deref());
        let below = below.and_then(|(lands, vault)| segments_below(vault, lands));
        let below = below.map(|names| names.join("/"));
        let there = below.as_deref().zip(vault.as_deref());
        let stands = match there.map(|(below, vault)| text_there(vault, below)) {
            None | Some(TextThere::NotRead) => Stands::NotRead,
            Some(TextThere::NoFile) => Stands::NoFile,
            Some(TextThere::Text(text)) => Stands::Text(LeftText(text.into())),
            Some(TextThere::Bytes(bytes)) => Stands::Bytes(bytes.into()),
        };
        PlaceOfAFile {
            file,
            lands,
            below,
            stands,
        }
    }

    /// The files a call is given to write, and what it leaves in each of those whose turns are kept.
    fn written(&self, call: &CallToJudge<'_>) -> Written {
        // One read of each, so that what it leaves is worked out from the text that is told as the one that stood.
        let read = RefCell::new(BTreeMap::<String, PlaceOfAFile>::new());
        let reads = |named: &str| {
            let known = read.borrow().get(named).cloned();
            known.unwrap_or_else(|| {
                let place = self.reads(call, named);
                read.borrow_mut().insert(named.to_owned(), place.clone());
                place
            })
        };
        let files = self
            .calls
            .files(call.tool, call.input, &|named| reads(named).text());
        let FilesOfACall::These(files) = files else {
            return Written {
                files: Vec::new(),
                files_are_not_told: matches!(files, FilesOfACall::NotTold),
            };
        };
        let files = files.into_iter().map(|left| {
            let place = reads(&left.file);
            WrittenFile {
                named: left.file,
                file: place.file,
                lands: place.lands,
                below: place.below,
                stands: place.stands,
                leaves: match left.leaves {
                    TextOf::NoFile => Leaves::NoFile,
                    TextOf::Text(text) => Leaves::Text(LeftText(text.into())),
                    TextOf::NotKnown => Leaves::NotKnown,
                },
                over: left.over,
            }
        });
        Written {
            files: files.collect(),
            files_are_not_told: false,
        }
    }
}

const SOURCES: &str = "sources";

struct Written {
    files: Vec<WrittenFile>,
    files_are_not_told: bool,
}

/// A file that a call is given to write.
struct WrittenFile {
    named: String,
    file: PathBuf,
    /// `None` where that cannot be told.
    lands: Option<PathBuf>,
    /// Its path in the folder whose turns are kept.
    below: Option<String>,
    stands: Stands,
    leaves: Leaves,
    over: Over,
}

#[derive(Clone)]
struct PlaceOfAFile {
    file: PathBuf,
    lands: Option<PathBuf>,
    below: Option<String>,
    stands: Stands,
}

impl PlaceOfAFile {
    fn text(&self) -> TextOf {
        match &self.stands {
            Stands::NoFile => TextOf::NoFile,
            Stands::Text(LeftText(text)) => TextOf::Text(text.to_string()),
            Stands::Bytes(_) | Stands::NotRead => TextOf::NotKnown,
        }
    }
}

#[derive(Default)]
struct Guarded {
    /// `None` where the words of the person stay as they are.
    goes: Option<Goes>,
    notes: Vec<WriteNote>,
}

fn repository_around(place: &Path) -> Option<PathBuf> {
    let top = place.ancestors().find(|above| above.join(".git").exists());
    top.map(Path::to_owned)
}

/// The job that changing this place would change, or the folder of them where it holds them all.
fn job_of(jobs: &PlaceOfJobs, from: &Path, changed: &ChangedPlace) -> Option<String> {
    let place = match changed.place.strip_prefix('~') {
        Some(rest) if rest.is_empty() || rest.starts_with('/') => {
            recorded_home_folder()?.join(rest.trim_start_matches('/'))
        }
        // Of another person.
        Some(_) => return None,
        None => from.join(&changed.place),
    };
    let all = || RULES_DIR.to_owned();
    let with_all_below = changed.part == ChangedPart::WithAllBelow;
    if changed.has_pattern {
        let place = place.to_str()?;
        let names: Vec<&str> = place.split('/').collect();
        let at = names.iter().position(|name| name.contains(['*', '?']))?;
        let (above, names) = names.split_at(at);
        let above = PathBuf::from(format!("{}/", above.join("/")));
        return jobs.is_matched(&above, names, with_all_below).then(all);
    }
    if changed.part == ChangedPart::TheRepository {
        let top = repository_around(&where_it_leads(&place)?)?;
        return jobs.stand_below(&top).then(all);
    }
    jobs.lands(&place)
        .or_else(|| (with_all_below && jobs.stand_below(&place)).then(all))
}

fn of_a_taught_job(file: String) -> WhyHeldBack {
    WhyHeldBack::PersonsWords {
        file,
        words: PersonsWords::Job,
    }
}

fn words_of(code: &str) -> Option<PersonsWords> {
    match code {
        "ruling-changed" => Some(PersonsWords::Ruling),
        "reading-changed" => Some(PersonsWords::Reading),
        "mine-changed" => Some(PersonsWords::Mine),
        _ => None,
    }
}

impl JudgeOfPanel {
    fn is_left_to_the_program(
        &self,
        call: &TalkCall<'_>,
        limit: TurnLimit,
        mode: Option<&str>,
    ) -> bool {
        // Under a limit the program is called so that it asks before the writes of Atlas's own server alone.
        let is_as_ours = limit == TurnLimit::Follows && call.asks_as_atlas_would(&self.opened);
        let does = if is_as_ours {
            CallDoes::Writes
        } else {
            call.does()
        };
        let asks = || self.calls.asks_before_ours(does, mode) == AgentAsks::ThePerson;
        self.calls.holds_by_itself(does) && (!(is_as_ours || call.is_of_atlas()) || asks())
    }
}

impl JudgesCalls for JudgeOfPanel {
    fn refuses_all(&self) -> Option<WhyHeldBack> {
        let is_off = self.in_use.one_left_the_list();
        is_off.then_some(WhyHeldBack::FolderLeftTheList)
    }

    fn judge(&self, call: &CallToJudge<'_>, limit: TurnLimit) -> Judged {
        if let Some(why) = self.refuses_all() {
            return Judged {
                goes: Goes::No(why),
                notes: Vec::new(),
                may_write: MayWrite::Nothing,
            };
        }
        let hand = self.hand.as_ref();
        let server_from = self.calls.server_from(call.server_from);
        if let Some(goes) = hand.and_then(|hand| hand.goes(call, server_from, limit)) {
            return Judged {
                goes,
                notes: Vec::new(),
                may_write: MayWrite::Nothing,
            };
        }
        let written = self.written(call);
        let files = &*written.files;
        let does = self.does(call, files);
        if let Some(job) = self.taught_job(call, does, files) {
            return Judged {
                goes: Goes::No(of_a_taught_job(job)),
                notes: Vec::new(),
                may_write: MayWrite::Nothing,
            };
        }
        let of_it = TalkCall {
            tool: call.tool,
            does,
            arguments: call.input,
            atlas_server: self.atlas_server.as_deref(),
            server_from,
            registered_server: &self.calls.in_a_tool(REGISTERED_SERVER),
            asking: self.calls.asks(call.mode),
        };
        let does = of_it.does();
        if let Some(round) = &self.round {
            let ruling = of_it.ruling(TurnLimit::Follows, &self.opened);
            let lands = match files {
                [file] => file.lands.as_deref(),
                _ => None,
            };
            return Judged {
                goes: round.goes(call, &of_it, ruling, lands),
                notes: Vec::new(),
                may_write: MayWrite::Nothing,
            };
        }
        let with_the_sources_asked_for = |goes| match goes {
            Goes::AsTheProgramFinds | Goes::Unasked
                if self.may_change_the_sources(call, does, files) =>
            {
                Goes::OnlyAsked
            }
            goes => goes,
        };
        let goes = match of_it.ruling(limit, &self.opened) {
            TalkRuling::LeftToTheAgent => self
                .goes_of_the_fix(call, does, files)
                .unwrap_or(Goes::AsTheProgramFinds),
            TalkRuling::Goes => Goes::Unasked,
            TalkRuling::Asks if self.is_left_to_the_program(&of_it, limit, call.mode) => {
                Goes::AsTheProgramFinds
            }
            TalkRuling::Asks => Goes::OnlyAsked,
            TalkRuling::HeldBack(why) => {
                return Judged {
                    goes: Goes::No(why),
                    notes: Vec::new(),
                    may_write: self.may_write(call, does, written.files),
                };
            }
        };
        let guarded = self.guards(call, &written);
        Judged {
            goes: guarded
                .goes
                .unwrap_or_else(|| with_the_sources_asked_for(goes)),
            notes: guarded.notes,
            may_write: self.may_write(call, does, written.files),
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

    fn runs_as(&self, agent: ProcessKey) {
        if let Some(hand) = &self.hand {
            hand.belongs_to(agent);
        }
    }

    fn hears_of_a_turn(&self, what: OfATurn) {
        if let Some(hand) = &self.hand {
            hand.hears_of_a_turn(what);
        }
    }

    fn is_let_go(&self, call: &CallLetGo) {
        if let Some(hand) = &self.hand {
            hand.is_let_go(call);
        }
    }
}

#[cfg(all(test, target_os = "macos"))]
#[path = "panel_judge_tests.rs"]
mod tests;

#[cfg(all(test, target_os = "macos"))]
#[path = "panel_judge_codex_tests.rs"]
mod codex_tests;
