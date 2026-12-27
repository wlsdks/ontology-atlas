//! What Atlas keeps of the turns of a panel's agent so that they can be undone. Which file a call changed, and
//! from which text to which, it takes from what the tool says of it and from the receipts of Atlas's own
//! tools. A change that neither says is asked about.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use agent_talk::program::{ToolCall, Wrote, WroteOver};
use agent_talk::{RunsOn, WhyNoUndo};
use connected_code::code_reader::refusal::path_refusal;
use shown_changes::withheld::is_secret_name;
use terminal_host::{
    CallEnd, FileToWrite, KeepsTurns, Leaves, LeftText, MayWrite, Stands, StoodUntilThen,
};

use crate::claude_calls::text_after;
use crate::turn_keeper::{
    BeforeIs, CallMay, LeftRunning, OPEN_ELSEWHERE, ReceiptsFile, Rewrote, TextThere, TurnKeeper,
    text_there,
};

/// What Atlas shows of no file by its name it does not copy either.
fn is_never_copied(path: &str) -> bool {
    path_refusal(path).is_some() || is_secret_name(path)
}

pub(super) struct Keeps {
    folder: PathBuf,
    keeper: TurnKeeper,
    receipts: Option<ReceiptsFile>,
    /// What each call that is given files to write was judged to do, until it ends.
    judged: BTreeMap<String, Vec<FileToWrite>>,
}

impl Keeps {
    pub(super) fn new(
        folder: String,
        conversation: String,
        receipts: Option<ReceiptsFile>,
    ) -> Self {
        Self {
            folder: PathBuf::from(&folder),
            keeper: TurnKeeper::new(folder, conversation, is_never_copied),
            receipts,
            judged: BTreeMap::new(),
        }
    }

    /// `None` for one that changes nothing that is kept.
    fn may(&mut self, call: &str, writes: &MayWrite) -> Option<CallMay> {
        Some(match writes {
            MayWrite::Nothing => return None,
            MayWrite::WhatACommandChanges => CallMay::RunACommand,
            MayWrite::WhatItsReceiptsSay if self.receipts.is_some() => CallMay::ChangeWithReceipts,
            MayWrite::WhatItsReceiptsSay | MayWrite::WhatNobodyTells => CallMay::ChangeUntold,
            MayWrite::Files(files) => {
                self.judged.insert(call.to_owned(), files.clone());
                let paths = files.iter().map(|file| file.path.clone());
                CallMay::ChangeFiles {
                    paths: paths.collect(),
                }
            }
        })
    }
}

/// The texts before and after a write. `None` is no file.
#[derive(Debug, PartialEq, Eq)]
struct Texts {
    before: Option<Vec<u8>>,
    before_is: BeforeIs,
    after: Option<Vec<u8>>,
}

const BYTE_ORDER_MARK: char = '\u{feff}';

fn plain(text: &str) -> String {
    text.trim_start_matches(BYTE_ORDER_MARK)
        .replace("\r\n", "\n")
}

/// How the lines of a text end and whether it has a byte order mark, which some tools leave out.
#[derive(Clone, Copy, PartialEq, Eq)]
struct Form {
    is_marked: bool,
    line_end: &'static str,
}

impl Form {
    /// `None` where its lines end in more than one way.
    fn of(text: &str) -> Option<Self> {
        let is_marked = text.starts_with(BYTE_ORDER_MARK);
        ["\n", "\r\n"]
            .map(|line_end| Self {
                is_marked,
                line_end,
            })
            .into_iter()
            .find(|form| form.gives(text) == text)
    }

    fn gives(self, text: &str) -> String {
        let lines = plain(text).replace('\n', self.line_end);
        if self.is_marked {
            format!("{BYTE_ORDER_MARK}{lines}")
        } else {
            lines
        }
    }
}

/// The texts of a file whose tool says nothing of them, as they were worked out when it was judged. `None` where
/// somebody may have saved over the one that stood, or where nobody can tell one of them.
fn worked_out(of: &FileToWrite, files: &[FileToWrite], folder: &Path) -> Option<Texts> {
    match &of.stood_until_then {
        StoodUntilThen::Surely => {}
        StoodUntilThen::NotKnown => return None,
        StoodUntilThen::IfItWentTo(path) => {
            let Leaves::Text(LeftText(left)) = &files.iter().find(|one| one.path == *path)?.leaves
            else {
                return None;
            };
            let is_there =
                matches!(text_there(folder, path), TextThere::Text(text) if *text == **left);
            is_there.then_some(())?;
        }
    }
    let before = match &of.stands {
        Stands::NoFile => None,
        Stands::Text(LeftText(text)) => Some(text.as_bytes().to_vec()),
        Stands::Bytes(bytes) => Some(bytes.to_vec()),
        Stands::NotRead => return None,
    };
    let after = match &of.leaves {
        Leaves::NoFile => None,
        Leaves::Text(LeftText(text)) => Some(text.as_bytes().to_vec()),
        Leaves::NotKnown => return None,
    };
    Some(Texts {
        before,
        before_is: BeforeIs::AsItStood,
        after,
    })
}

/// The tool says which text it wrote over, which may be another than was judged: somebody saved in between.
/// `None` where nobody can tell the whole of both texts. `stands` is what is in the file now.
fn told(judged: &FileToWrite, call: &ToolCall, wrote: &Wrote, stands: &TextThere) -> Option<Texts> {
    let after_an_edit = |now: Option<&str>| text_after(&call.tool, &call.input, now);
    // An edit leaves the ends of the lines as they were, so what it left has them still.
    let left_in = |told: &str| match stands {
        TextThere::Text(stands) if wrote.leaves.is_none() => {
            let left = after_an_edit(Some(&plain(told)))?;
            (plain(stands) == left).then(|| Form::of(stands))?
        }
        _ => None,
    };
    let spelled = |told: &str| match left_in(told) {
        Some(form) => (Some(form.gives(told)), BeforeIs::AsItStood),
        None => (Some(told.to_owned()), BeforeIs::ItsWordsAlone),
    };
    let (before, before_is) = match (&wrote.over, &judged.stands) {
        (WroteOver::NotSaid, _) | (WroteOver::Text(_), Stands::NotRead) => return None,
        // The tool can only tell of such a file with its unreadable bytes replaced.
        (WroteOver::Text(told), Stands::Bytes(bytes)) => {
            if plain(&String::from_utf8_lossy(bytes)) != plain(told) {
                return None;
            }
            let after = wrote.leaves.clone();
            return Some(Texts {
                before: Some(bytes.to_vec()),
                before_is: BeforeIs::AsItStood,
                after: Some(after.or_else(|| after_an_edit(Some(told)))?.into_bytes()),
            });
        }
        (WroteOver::NoFile, _) => (None, BeforeIs::AsItStood),
        // It tells how the lines end as well, so it is the text itself.
        (WroteOver::Text(told), _) if plain(told) != *told => {
            (Some(told.clone()), BeforeIs::AsItStood)
        }
        (WroteOver::Text(told), Stands::Text(LeftText(text))) => {
            let (known, left_in) = (Form::of(text), left_in(told));
            if plain(text) == plain(told) {
                // Somebody changed the ends alone, before the tool or after it.
                let is_kept = known.is_none() || left_in.is_none_or(|left| Some(left) == known);
                (
                    Some(is_kept.then(|| text.to_string())?),
                    BeforeIs::AsItStood,
                )
            } else {
                spelled(told)
            }
        }
        (WroteOver::Text(told), Stands::NoFile) => spelled(told),
    };
    let after = match &wrote.leaves {
        Some(leaves) => leaves.clone(),
        None => after_an_edit(before.as_deref())?,
    };
    Some(Texts {
        before: before.map(String::into_bytes),
        before_is,
        after: Some(after.into_bytes()),
    })
}

impl KeepsTurns for Keeps {
    fn begin(
        &mut self,
        still_running: &[String],
        left_running: RunsOn,
    ) -> Result<String, WhyNoUndo> {
        self.end();
        self.judged.retain(|call, _| still_running.contains(call));
        let left_running = match left_running {
            RunsOn::Nothing => LeftRunning::Nothing,
            RunsOn::MayBe => LeftRunning::Perhaps,
        };
        self.keeper
            .begin(still_running, left_running)
            .map_err(|why| {
                if why == OPEN_ELSEWHERE {
                    return WhyNoUndo::OtherConversation;
                }
                log::warn!("no undo of an agent's turn: {why}");
                WhyNoUndo::NoCopy
            })
    }

    fn before_a_write(&mut self, call: &str, writes: &MayWrite) {
        if let Some(may) = self.may(call, writes) {
            self.keeper.before_a_write(call, may);
        }
    }

    fn may_have_written(&mut self, call: &str, writes: &MayWrite) {
        if let Some(may) = self.may(call, writes) {
            self.keeper.may_have_written(call, may);
        }
    }

    fn never_ran(&mut self, call: &str) {
        self.judged.remove(call);
        self.keeper.never_ran(call);
    }

    fn ended(&mut self, call: &ToolCall, how: CallEnd) {
        let judged = self.judged.remove(&call.id);
        let judged = judged.filter(|_| how == CallEnd::Done).unwrap_or_default();
        let texts = judged.iter().filter_map(|file| {
            let texts = match &call.wrote {
                Some(wrote) => told(file, call, wrote, &text_there(&self.folder, &file.path)),
                None => worked_out(file, &judged, &self.folder),
            };
            Some((file, texts?))
        });
        let texts: Vec<_> = texts.collect();
        let rewrote = texts.iter().map(|(file, texts)| Rewrote {
            path: &file.path,
            before: texts.before.as_deref(),
            before_is: texts.before_is,
            after: texts.after.as_deref(),
        });
        let rewrote: Vec<_> = rewrote.collect();
        let receipts = self.receipts.as_mut().map(ReceiptsFile::new_ones);
        self.keeper
            .ended(&call.id, &rewrote, receipts.unwrap_or_default());
    }

    fn ended_unheard(&mut self) {
        self.keeper.ended_unheard();
    }

    fn end(&mut self) {
        if let Some(receipts) = &mut self.receipts {
            self.keeper.has_receipts(receipts.new_ones());
        }
        self.keeper.end();
    }
}
