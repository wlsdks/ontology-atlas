use std::convert::Infallible;
use std::time::Duration;

use atlas_contract::{Budget, Count, Fetch, Fetches, Halt, Moment, Operation, Text, wire};

use crate::compositions::task_asks::found_again::{FoundTalk, GoesOn};
use crate::compositions::task_asks::kept_talks::KeptPanel;
use crate::compositions::task_asks::panels::{LineStands, RunKind};
use crate::compositions::task_asks::program_of_talk::ProgramOfTalk;
use crate::compositions::task_asks::reads::Reads;
use crate::vault::AskedVault;

const LONGEST_ID: usize = 64;

pub(crate) struct PanelTalks;

/// Whose conversations: those of a folder the person opened, or those of a fix in its worktree.
#[wire(input)]
pub(crate) struct TalksOf {
    pub(crate) folder: AskedVault,
    pub(crate) fix: Option<Text<LONGEST_ID>>,
}

impl TalksOf {
    pub(crate) fn run(&self) -> RunKind {
        let fix = self.fix.as_ref();
        fix.map_or(RunKind::InTheFolder, |fix| {
            RunKind::OnAFix(fix.as_str().to_owned())
        })
    }
}

#[wire(output)]
#[derive(Debug, Default)]
pub(crate) struct PanelTalksOutput {
    /// The newest first. None where the folder is not one of these any more.
    talks: Vec<ListedTalk>,
    /// Lines that are damaged, or that a newer Atlas wrote.
    unreadable: Count,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) struct PanelTalkId(String);

#[wire(output)]
#[derive(Debug)]
pub(crate) struct ListedTalk {
    /// Of its first opening. It goes on by this, and its undo is kept by it.
    id: PanelTalkId,
    program: ListedProgram,
    /// Under which `task_talk` tells it now. `None` until `panel_talk` has brought it back.
    terminal: Option<String>,
    /// Whether an agent of it may still run there.
    runs: bool,
    /// How it began, in short and with secrets masked.
    words: String,
    panel: ListedPanel,
    /// It asks before each write whatever the settings say.
    keeps_asking: bool,
    started_at: Option<Moment>,
    last_at: Option<Moment>,
    goes_on: TalkGoesOn,
    /// Whether it planned when its agent last said in which mode it is. `None` where none said.
    plans: Option<bool>,
    /// `false`: Atlas could not write its line, so it is not found again after Atlas was closed.
    is_kept: bool,
}

/// It goes on with this one and with no other.
#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ListedProgram {
    ClaudeCode,
    Codex,
}

#[wire(output)]
#[derive(Debug)]
pub(crate) enum ListedPanel {
    OfTheFolder,
    OfAJob { job: String },
}

#[wire(output)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum TalkGoesOn {
    MayGoOn,
    /// Its program has it no more.
    Gone,
    /// It can be read, and only a new one can be begun: it is of the time before Claude Code ran in a terminal here.
    OnlyRead,
}

impl From<FoundTalk> for ListedTalk {
    fn from(found: FoundTalk) -> Self {
        let FoundTalk {
            line,
            line_stands,
            terminal,
            runs,
            goes_on,
        } = found;
        Self {
            id: PanelTalkId(line.id.to_string()),
            program: match line.program {
                ProgramOfTalk::ClaudeCode => ListedProgram::ClaudeCode,
                ProgramOfTalk::Codex => ListedProgram::Codex,
            },
            terminal,
            runs,
            words: line.words,
            panel: match line.panel {
                KeptPanel::OfTheFolder => ListedPanel::OfTheFolder,
                KeptPanel::OfAJob { job } => ListedPanel::OfAJob { job },
            },
            keeps_asking: line.keeps_asking,
            started_at: Moment::at_epoch_ms(line.started_at),
            last_at: Moment::at_epoch_ms(line.last_at),
            goes_on: match goes_on {
                GoesOn::MayGoOn => TalkGoesOn::MayGoOn,
                GoesOn::Gone => TalkGoesOn::Gone,
                GoesOn::OnlyRead => TalkGoesOn::OnlyRead,
            },
            plans: line.plans,
            is_kept: line_stands == LineStands::AsItShould,
        }
    }
}

impl Operation for PanelTalks {
    const NAME: &'static str = "panel_talks";
    const SUMMARY: &'static str =
        "The conversations of a folder's panels, also those of before Atlas was closed.";
}

impl Fetch for PanelTalks {
    const DEADLINE: Duration = Duration::from_secs(5);
    type Input = TalksOf;
    type Output = PanelTalksOutput;
    type Failure = Infallible;
}

impl Fetches<PanelTalks> for Reads {
    fn fetch(&self, of: TalksOf, budget: &Budget) -> Result<PanelTalksOutput, Halt<Infallible>> {
        let run = of.run();
        let Ok(place) = self.app.place_of(&of.folder, &run) else {
            return Ok(PanelTalksOutput::default());
        };
        let found = self.talks_in(place.folder(), &run);
        budget.left()?;
        Ok(PanelTalksOutput {
            talks: found.talks.into_iter().map(Into::into).collect(),
            unreadable: Count::of(found.unreadable as u64),
        })
    }
}
