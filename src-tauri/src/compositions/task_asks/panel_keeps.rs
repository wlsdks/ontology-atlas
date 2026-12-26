//! What Atlas keeps of the turns of a panel's agent so that they can be undone. Which file a call changed, and
//! from which text to which, it takes from what the tool says of it and from the receipts of Atlas's own
//! tools. A change that neither says is asked about.

use std::collections::BTreeMap;

use agent_talk::program::{ToolCall, WroteOver};
use agent_talk::{RunsOn, WhyNoUndo};
use terminal_host::{KeepsTurns, LeftText, MayWrite, Stands};

use crate::claude_calls::text_after;
use crate::turn_keeper::{CallMay, LeftRunning, OPEN_ELSEWHERE, ReceiptsFile, Rewrote, TurnKeeper};

pub(super) struct Keeps {
    keeper: TurnKeeper,
    receipts: Option<ReceiptsFile>,
    /// What each call that writes one file was judged to do, until it ends.
    judged: BTreeMap<String, JudgedWrite>,
}

struct JudgedWrite {
    path: String,
    stands: Stands,
    leaves: Option<LeftText>,
}

impl Keeps {
    pub(super) fn new(
        folder: String,
        conversation: String,
        receipts: Option<ReceiptsFile>,
    ) -> Self {
        Self {
            keeper: TurnKeeper::new(folder, conversation),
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
            MayWrite::OneFile {
                path,
                stands,
                leaves,
            } => {
                let judged = JudgedWrite {
                    path: path.clone(),
                    stands: stands.clone(),
                    leaves: leaves.clone(),
                };
                self.judged.insert(call.to_owned(), judged);
                CallMay::ChangeFile { path: path.clone() }
            }
        })
    }
}

/// The texts before and after a write. `None` is no file.
#[derive(Debug, PartialEq, Eq)]
struct Texts {
    before: Option<String>,
    after: String,
}

const BYTE_ORDER_MARK: char = '\u{feff}';

/// Some tools tell of a text without its byte order mark and with other ends of its lines.
fn is_the_same_as_told(on_the_disk: &str, told: &str) -> bool {
    let plain = |text: &str| {
        text.trim_start_matches(BYTE_ORDER_MARK)
            .replace("\r\n", "\n")
    };
    on_the_disk == told || plain(on_the_disk) == plain(told)
}

fn is_told_as_it_is(on_the_disk: &str) -> bool {
    !on_the_disk.starts_with(BYTE_ORDER_MARK) && !on_the_disk.contains('\r')
}

/// The tool says which text it wrote over, which may be another than was judged: somebody saved in between.
/// `None` where nobody can tell the whole of both texts.
fn texts(judged: &JudgedWrite, call: &ToolCall) -> Option<Texts> {
    let as_judged = || {
        let before = match &judged.stands {
            Stands::NoFile => None,
            Stands::Text(LeftText(text)) => Some(text.to_string()),
            Stands::NotRead => return None,
        };
        let LeftText(after) = judged.leaves.as_ref()?;
        let after = after.to_string();
        Some(Texts { before, after })
    };
    let Some(wrote) = &call.wrote else {
        return as_judged();
    };
    let before = match (&wrote.over, &judged.stands) {
        (WroteOver::NotSaid, _) | (WroteOver::Text(_), Stands::NotRead) => return None,
        (WroteOver::NoFile, _) => None,
        (WroteOver::Text(told), Stands::Text(LeftText(text))) => {
            if is_the_same_as_told(text, told) {
                Some(text.to_string())
            } else if is_told_as_it_is(text) {
                Some(told.clone())
            } else {
                return None;
            }
        }
        (WroteOver::Text(told), Stands::NoFile) => Some(told.clone()),
    };
    let given = || text_after(&call.tool, &call.input, before.as_deref());
    let after = wrote.leaves.clone().or_else(given)?;
    Some(Texts { before, after })
}

impl KeepsTurns for Keeps {
    fn begin(
        &mut self,
        still_running: &[String],
        left_running: RunsOn,
    ) -> Result<String, WhyNoUndo> {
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

    fn ended(&mut self, call: &ToolCall) {
        let judged = self.judged.remove(&call.id);
        let judged = judged.as_ref();
        let texts = judged.and_then(|judged| Some((judged, texts(judged, call)?)));
        let rewrote = texts.as_ref().map(|(judged, texts)| Rewrote {
            path: &judged.path,
            before: texts.before.as_deref(),
            after: &texts.after,
        });
        let receipts = self.receipts.as_mut().map(ReceiptsFile::new_ones);
        self.keeper
            .ended(&call.id, rewrote.as_ref(), receipts.unwrap_or_default());
    }

    fn ended_unheard(&mut self) {
        self.keeper.ended_unheard();
    }

    fn end(&mut self) {
        self.keeper.end();
    }
}
