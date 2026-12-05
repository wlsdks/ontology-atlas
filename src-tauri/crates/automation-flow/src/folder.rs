//! The automation files of an opened folder, each judged: `automations/<name>.md` at the folder's
//! root, in an organization folder and in a codebase folder alike. A file that is refused is
//! listed with its refusals; its neighbours are judged as if it were not there.

use confined_files::VaultRoot;
use serde::Serialize;

use crate::judge::{judge, Automation};
use crate::layout_order::{layout_order, LayoutOrder};
use crate::refusal::{Refusal, Unreadable};
use crate::sentence::{sentence_parts, SentenceParts};
use crate::values::FolderKind;

/// The folder at the root of an opened folder that holds its automations.
pub const AUTOMATIONS_DIR: &str = "automations";

/// One automation file and what the judge answered.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ListedAutomation {
    /// `automations/<name>.md`, `/`-separated.
    pub path: String,
    /// The file's name without `.md`: the automation's id, which another automation's start names.
    pub name: String,
    pub answer: Answer,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "camelCase")]
pub enum Answer {
    Judged {
        /// Boxed: a judged automation is far larger than a list of refusals.
        automation: Box<Automation>,
        layout: LayoutOrder,
        sentence: SentenceParts,
    },
    Refused {
        /// The first [`MOST_REFUSALS_PER_FILE`] refusals, in the order the judge found them.
        refusals: Vec<Refusal>,
        /// How many refusals past those the file also has.
        more: usize,
    },
    /// The file was listed and then could not be read: gone, or refused by the folder's access.
    NotRead,
}

impl Answer {
    pub fn of(bytes: Vec<u8>, kind: FolderKind) -> Self {
        match judge(bytes, kind) {
            Ok(automation) => Self::Judged {
                layout: layout_order(&automation),
                sentence: sentence_parts(&automation),
                automation: Box::new(automation),
            },
            Err(mut refusals) => {
                let more = refusals.len().saturating_sub(MOST_REFUSALS_PER_FILE);
                refusals.truncate(MOST_REFUSALS_PER_FILE);
                Self::Refused { refusals, more }
            }
        }
    }
}

/// The largest automation file read, in bytes. A larger file is refused as too large without being
/// read: an automation is a few kilobytes, and its frontmatter alone is capped well below this.
pub const AUTOMATION_FILE_MAX_BYTES: u64 = 256 * 1024;
/// The most refusals listed for one file; the rest are counted in [`Answer::Refused`]'s `more`.
pub const MOST_REFUSALS_PER_FILE: usize = 20;
/// The most automation files listed for one folder, in path order; the rest are counted in
/// [`AutomationListing`]'s `not_listed` and not read.
pub const MOST_AUTOMATIONS_LISTED: usize = 200;

/// The automation files of a folder, at most [`MOST_AUTOMATIONS_LISTED`] of them.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AutomationListing {
    pub automations: Vec<ListedAutomation>,
    /// How many more files `automations/` holds past the cap, unread.
    pub not_listed: usize,
}

/// Every `automations/<name>.md` of `root` judged for a folder of `kind`, in path order, at most
/// [`MOST_AUTOMATIONS_LISTED`]. A file in a folder below `automations/` is not an automation. The
/// folder's own listing skips hidden names and links that leave it, as it does for every Markdown
/// file. A file over [`AUTOMATION_FILE_MAX_BYTES`] is refused by its size before it is read.
pub fn read_automations(root: &VaultRoot, kind: FolderKind) -> AutomationListing {
    let listing = root.markdown_listing();
    let mut found: Vec<(String, String, &confined_files::ConfinedPath)> = listing
        .files()
        .iter()
        .filter_map(|file| {
            let slug = root.slug_of(file)?;
            let name = slug.strip_prefix(AUTOMATIONS_DIR)?.strip_prefix('/')?;
            (!name.contains('/')).then(|| (format!("{slug}.md"), name.to_string(), file))
        })
        .collect();
    found.sort_by(|left, right| left.0.cmp(&right.0));
    let not_listed = found.len().saturating_sub(MOST_AUTOMATIONS_LISTED);
    let automations = found
        .into_iter()
        .take(MOST_AUTOMATIONS_LISTED)
        .map(|(path, name, file)| ListedAutomation {
            path,
            name,
            answer: answer_for(file, kind),
        })
        .collect();
    AutomationListing {
        automations,
        not_listed,
    }
}

fn answer_for(file: &confined_files::ConfinedPath, kind: FolderKind) -> Answer {
    let too_large = || Answer::Refused {
        refusals: vec![Refusal::Unreadable {
            reason: Unreadable::TooLarge,
        }],
        more: 0,
    };
    match file.stamp() {
        Ok(Some(stamp)) if stamp.size() > AUTOMATION_FILE_MAX_BYTES => return too_large(),
        Ok(Some(_)) => {}
        Ok(None) | Err(_) => return Answer::NotRead,
    }
    match file.read_snapshot() {
        // The file may have grown between the look and the read.
        Ok(Some(snapshot)) if snapshot.bytes.len() as u64 > AUTOMATION_FILE_MAX_BYTES => {
            too_large()
        }
        Ok(Some(snapshot)) => Answer::of(snapshot.bytes, kind),
        Ok(None) | Err(_) => Answer::NotRead,
    }
}
