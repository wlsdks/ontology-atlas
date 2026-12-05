//! The automation files of an opened folder, each judged: `automations/<name>.md` at the folder's
//! root, in an organization folder and in a codebase folder alike. A file that is refused is
//! listed with its refusals; its neighbours are judged as if it were not there.

use confined_files::VaultRoot;
use serde::Serialize;

use crate::judge::{judge, Automation};
use crate::layout_order::{layout_order, LayoutOrder};
use crate::refusal::Refusal;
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
        refusals: Vec<Refusal>,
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
            Err(refusals) => Self::Refused { refusals },
        }
    }
}

/// Every `automations/<name>.md` of `root` judged for a folder of `kind`, in path order. A file
/// in a folder below `automations/` is not an automation. The folder's own listing skips hidden
/// names and links that leave it, as it does for every Markdown file.
pub fn read_automations(root: &VaultRoot, kind: FolderKind) -> Vec<ListedAutomation> {
    let listing = root.markdown_listing();
    let mut listed: Vec<ListedAutomation> = listing
        .files()
        .iter()
        .filter_map(|file| {
            let slug = root.slug_of(file)?;
            let name = slug.strip_prefix(AUTOMATIONS_DIR)?.strip_prefix('/')?;
            if name.contains('/') {
                return None;
            }
            let answer = match file.read_snapshot() {
                Ok(Some(snapshot)) => Answer::of(snapshot.bytes, kind),
                Ok(None) | Err(_) => Answer::NotRead,
            };
            Some(ListedAutomation {
                path: format!("{slug}.md"),
                name: name.to_string(),
                answer,
            })
        })
        .collect();
    listed.sort_by(|left, right| left.path.cmp(&right.path));
    listed
}
