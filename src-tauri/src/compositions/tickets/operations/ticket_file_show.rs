use atlas_contract::{Cue, Gives, Operation, Text, wire};
use work_tickets::TicketNumber;

use crate::compositions::tickets::act_failure::TicketActFailure;
use crate::compositions::tickets::reads::Reads;
use crate::compositions::tickets::row::{LONGEST_NUMBER, LONGEST_PATH};

pub(crate) struct TicketFileShow;

#[wire(input)]
pub(crate) struct TicketFileShowInput {
    /// Any folder of the repository the person opened.
    repository_path: Text<LONGEST_PATH>,
    /// `T-214`. The file is found by it, and no path is taken from the page.
    number: Text<LONGEST_NUMBER>,
    how: ShowFile,
}

#[wire(input)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum ShowFile {
    /// In the program this computer opens text with; it is never run.
    AsText,
    /// Selected in Finder, Explorer or the file manager.
    InFolder,
}

impl Operation for TicketFileShow {
    const NAME: &'static str = "ticket_file_show";
    const SUMMARY: &'static str =
        "Opens the file of a ticket as text, or shows it in its folder, also one that is damaged.";
}

impl Cue for TicketFileShow {
    const NEVER_WAITS: &'static str = "it starts a thread and waits for nothing of it";
    type Input = TicketFileShowInput;
    type Failure = TicketActFailure;
}

impl Gives<TicketFileShow> for Reads {
    fn give(&self, input: TicketFileShowInput) -> Result<(), TicketActFailure> {
        let number = TicketNumber::parse(input.number.as_str());
        let number = number.ok_or(TicketActFailure::NotThere)?;
        let reads = self.clone();
        (self.needs.later)(Box::new(move || {
            let Ok(asked) = reads.asked(input.repository_path.as_str()) else {
                log::warn!("the file of a ticket was not shown: its folder was not read");
                return;
            };
            let file = asked.store.file_of(number);
            let shown = match input.how {
                ShowFile::AsText => granted_vault::open_as_text(&file),
                ShowFile::InFolder => granted_vault::select_in_file_manager(&file),
            };
            if let Err(error) = shown {
                log::warn!("the file of a ticket was not shown: {error}");
            }
        }));
        Ok(())
    }
}
