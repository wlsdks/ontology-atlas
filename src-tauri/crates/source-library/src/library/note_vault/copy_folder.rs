//! The folder under `sources/obsidian/` one vault's copies go to, and what each copy there is.
//! Two vaults may share a name, so the record says whose a folder is, not the name; and what
//! could not be looked at is never taken for absent.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use confined_files::{composed_name, copy_hashing, folded_name};

use super::super::discovery_rules::{DISCOVERY_MAX_DEPTH, SkipReason};
use super::super::file_hashing::hash_path;
use super::super::import_destination::{
    SOURCES_DIR, refuse_linked_folder, spelled_in, split_destination,
};
use super::super::source_offer::{SourceOffer, open_offered_file};
use super::copies_record::{RecordedFolder, recorded_folders};
use super::walk::{VaultWalk, note_rule};
use super::{NOTE_VAULT_SOURCES_FOLDER, NoteVaultChange, RememberedVault};
use granted_vault::{GrantedVault, may_look_at};

/// A note that can be copied.
pub(super) struct Note {
    /// Its path below the vault, as the vault spells it.
    pub(super) within: String,
    /// Where its copy lands below the copy folder, composed (NFC); a name loses a leading dot or
    /// space on the way.
    pub(super) below: String,
    pub(super) offer: SourceOffer,
}

/// How Atlas knows the folder a vault's copies go to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) enum Standing {
    /// Nothing was copied there yet.
    New,
    /// The record names this vault.
    Ours,
    /// No vault that still exists is recorded for it, and most copies there hold this vault's
    /// bytes: the vault moved, or the record was lost.
    Recognised,
    /// A link or a file stands in its way: nothing there is read, and the copy refuses it.
    Blocked,
}

#[derive(Debug)]
pub(super) struct CopyFolder {
    pub(super) name: String,
    pub(super) path: PathBuf,
    pub(super) standing: Standing,
    pub(super) recorded: RecordedFolder,
    /// The recorded hashes by folded path, made for the first path the record spells otherwise.
    recorded_folded: OnceLock<HashMap<String, String>>,
}

/// A note against its copy.
pub(super) struct Comparison {
    pub(super) change: NoteVaultChange,
    /// The copy's sha256 when Atlas can vouch that nobody's words are lost by replacing it: it
    /// wrote those bytes, or the note holds the same.
    pub(super) vouched: Option<String>,
    /// The sha256 of a copy nothing is recorded of: only the person may have it replaced.
    pub(super) unrecorded: Option<String>,
}

impl Comparison {
    fn of(change: NoteVaultChange, vouched: Option<String>) -> Self {
        Self {
            change,
            vouched,
            unrecorded: None,
        }
    }
}

impl CopyFolder {
    /// The folder the record names for `vault`, else the first of `name`, `name (2)`, … that is
    /// free or recognised by its bytes. A folder of another vault's copies is passed over.
    pub(super) fn of_vault(root: &GrantedVault, vault: &RememberedVault, notes: &[Note]) -> Self {
        let sources = root.join(SOURCES_DIR);
        let vaults = sources.join(NOTE_VAULT_SOURCES_FOLDER);
        let folder = |name: &str, standing, recorded: Option<RecordedFolder>| Self {
            path: vaults.join(name),
            name: name.to_string(),
            standing,
            recorded: recorded.unwrap_or_default(),
            recorded_folded: OnceLock::new(),
        };
        let own_name = vault.copy_folder_name();
        if refuse_linked_folder(&sources).is_err() || refuse_linked_folder(&vaults).is_err() {
            return folder(&own_name, Standing::Blocked, None);
        }
        let mut record = recorded_folders(root);
        let ours = record.iter().find(|(name, recorded)| {
            let path = vaults.join(name);
            // The name came from a file in the folder, so it is held to the rule of any name.
            split_destination(name).is_some_and(|(parts, safe)| parts.is_empty() && safe == **name)
                && (recorded.vault == vault.key || leads_to(&recorded.vault, &vault.canonical))
                && refuse_linked_folder(&path).is_ok()
                && !CopiesThere::below(&path).are_none()
        });
        if let Some(name) = ours.map(|(name, _)| name.clone()) {
            return folder(&name, Standing::Ours, record.remove(&name));
        }
        (1_usize..)
            .find_map(|number| {
                let name = match number {
                    1 => own_name.clone(),
                    _ => format!("{own_name} ({number})"),
                };
                let path = vaults.join(&name);
                if refuse_linked_folder(&path).is_err() {
                    return Some(folder(&name, Standing::Blocked, None));
                }
                if CopiesThere::below(&path).are_none() {
                    return Some(folder(&name, Standing::New, None));
                }
                // A disk that ignores letter case opens a folder recorded in another case by this
                // name, so the record is asked as such a disk would be, and keeps its spelling.
                let spelled_alike = folded_name(&name);
                let known_as = [&name]
                    .into_iter()
                    .chain(record.keys())
                    .find(|known| {
                        record.contains_key(*known) && folded_name(known) == spelled_alike
                    })
                    .cloned();
                let entry = known_as.as_ref().and_then(|name| record.remove(name));
                if entry
                    .as_ref()
                    .is_some_and(|folder| may_still_be_there(&folder.vault))
                {
                    return None;
                }
                let name = known_as.unwrap_or(name);
                Some(folder(&name, Standing::Recognised, entry))
                    .filter(|folder| folder.mostly_holds(notes))
            })
            .unwrap_or_else(|| folder(&own_name, Standing::Blocked, None))
    }

    pub(super) fn holds_earlier_copies(&self) -> bool {
        matches!(self.standing, Standing::Ours | Standing::Recognised)
    }

    /// What Atlas last wrote to the copy at `below`. A vault folder renamed in letter case alone still
    /// reaches that copy on a disk that ignores case, while the record has the earlier spelling.
    fn recorded_hash(&self, below: &str) -> Option<&String> {
        let copies = &self.recorded.copies;
        copies.get(below).or_else(|| {
            let folded = self.recorded_folded.get_or_init(|| {
                copies
                    .iter()
                    .map(|(below, hash)| (folded_name(below), hash.clone()))
                    .collect()
            });
            folded.get(&folded_name(below))
        })
    }

    /// `/`-joined `below` under the folder, joined part by part for a Windows verbatim path, each
    /// part as the folder spells it when it is there.
    fn at(&self, below: &str) -> PathBuf {
        below.split('/').fold(self.path.clone(), |path, part| {
            let spelled = spelled_in(&path, part);
            path.join(spelled.as_deref().unwrap_or(part))
        })
    }

    /// More copies hold their note's very bytes than do not. An empty note says nothing: any
    /// vault may hold one.
    fn mostly_holds(&self, notes: &[Note]) -> bool {
        let (mut alike, mut unlike) = (0_usize, 0_usize);
        for note in notes.iter().filter(|note| note.offer.length() > 0) {
            match self.compare(note).change {
                NoteVaultChange::New => {}
                NoteVaultChange::Same => alike += 1,
                NoteVaultChange::Changed
                | NoteVaultChange::Edited
                | NoteVaultChange::Unrecorded => unlike += 1,
            }
        }
        alike > unlike
    }

    /// The note against its copy. Only an absent path holds no copy: any other failure to look is
    /// `changed`, never `new`, so the copy step says why it failed. A copy reached through a
    /// linked folder is never read: `changed`, and the copy refuses the link.
    pub(super) fn compare(&self, note: &Note) -> Comparison {
        if self.standing == Standing::Blocked {
            return Comparison::of(NoteVaultChange::New, None);
        }
        let landed = self.at(&note.below);
        let copy = match fs::symlink_metadata(&landed) {
            Err(error) if is_absent(&error) => {
                return Comparison::of(NoteVaultChange::New, None);
            }
            Ok(copy) if copy.is_file() && !linked_folder_between(&self.path, &landed) => copy,
            _ => return Comparison::of(NoteVaultChange::Changed, None),
        };
        let Ok(copy_hash) = hash_path(&landed) else {
            return Comparison::of(NoteVaultChange::Changed, None);
        };
        let recorded = self.recorded_hash(&note.below);
        let same_length = copy.len() == note.offer.length();
        if !same_length && recorded == Some(&copy_hash) {
            return Comparison::of(NoteVaultChange::Changed, Some(copy_hash));
        }
        // A length alone tells an unrecorded copy apart; only an edited one's note is read for more.
        let note_hash = match (same_length || recorded.is_some()).then(|| note_hash(&note.offer)) {
            // The note could not be read, so nobody knows whether the copy differs.
            Some(None) if recorded != Some(&copy_hash) => {
                return Comparison::of(NoteVaultChange::Changed, None);
            }
            read => read.flatten(),
        };
        if note_hash.as_ref() == Some(&copy_hash) {
            return Comparison::of(NoteVaultChange::Same, Some(copy_hash));
        }
        match recorded {
            Some(recorded) if *recorded == copy_hash => {
                Comparison::of(NoteVaultChange::Changed, Some(copy_hash))
            }
            Some(recorded) if note_hash.as_ref() == Some(recorded) => {
                Comparison::of(NoteVaultChange::Same, None)
            }
            Some(_) => Comparison::of(NoteVaultChange::Edited, None),
            None => Comparison {
                unrecorded: Some(copy_hash),
                ..Comparison::of(NoteVaultChange::Unrecorded, None)
            },
        }
    }

    pub(super) fn copies_there(&self) -> CopiesThere {
        CopiesThere::below(&self.path)
    }
}

/// A recorded vault's path leads to `vault`: through a link left where it was, or a parent folder
/// renamed only in letter case.
fn leads_to(recorded: &str, vault: &Path) -> bool {
    let recorded = Path::new(recorded);
    may_look_at(recorded)
        && confined_files::verbatim::canonicalize(recorded).is_ok_and(|real| real == vault)
}

/// The disk does not say a recorded vault is gone. One it may not be asked about, since the record
/// can come with a repository somebody else wrote, counts as there.
fn may_still_be_there(recorded: &str) -> bool {
    let recorded = Path::new(recorded);
    !may_look_at(recorded) || !fs::symlink_metadata(recorded).is_err_and(|error| is_absent(&error))
}

/// The path does not exist, or a file stands where a folder on its way should be. Any other
/// failure to look says nothing of what is there.
fn is_absent(error: &std::io::Error) -> bool {
    matches!(
        error.kind(),
        std::io::ErrorKind::NotFound | std::io::ErrorKind::NotADirectory
    )
}

fn note_hash(offer: &SourceOffer) -> Option<String> {
    let mut file = open_offered_file(offer).ok()?;
    let (hash, _) = copy_hashing(&mut file, &mut std::io::sink()).ok()?;
    Some(hash)
}

/// A folder below `landing` on the way to `landed` is a link.
fn linked_folder_between(landing: &Path, landed: &Path) -> bool {
    landed.starts_with(landing)
        && landed
            .ancestors()
            .skip(1)
            .take_while(|folder| *folder != landing)
            .any(|folder| fs::symlink_metadata(folder).is_ok_and(|kind| kind.is_symlink()))
}

/// Regular files in a copy folder, links not followed and dot entries left out: they are not the
/// vault's.
pub(super) struct CopiesThere {
    /// By `/`-joined composed path below the folder, and that path as the disk spells it.
    files: Vec<(String, PathBuf)>,
    /// A folder on the way could not be listed.
    partly_unread: bool,
}

impl CopiesThere {
    fn below(landing: &Path) -> Self {
        let mut found = Self {
            files: Vec::new(),
            partly_unread: false,
        };
        let mut folders = vec![(PathBuf::new(), String::new(), 0)];
        while let Some((path, within, depth)) = folders.pop() {
            let entries = match fs::read_dir(landing.join(&path)) {
                Ok(entries) => entries,
                Err(error) => {
                    found.partly_unread |= !is_absent(&error);
                    continue;
                }
            };
            for entry in entries {
                let Ok(entry) = entry else {
                    found.partly_unread = true;
                    continue;
                };
                let os_name = entry.file_name();
                let name = os_name.to_string_lossy();
                if name.starts_with('.') {
                    continue;
                }
                let below = if within.is_empty() {
                    name.into_owned()
                } else {
                    format!("{within}/{name}")
                };
                let below = composed_name(&below).into_owned();
                match entry.file_type() {
                    Ok(kind) if kind.is_dir() && depth < DISCOVERY_MAX_DEPTH => {
                        folders.push((path.join(os_name), below, depth + 1));
                    }
                    Ok(kind) if kind.is_file() => found.files.push((below, path.join(os_name))),
                    _ => {}
                }
            }
        }
        found
    }

    /// Copies whose note the vault no longer holds. A path the walk did not meet by its bytes is
    /// looked up in the vault, so a folder renamed only in letter case, or a name whose Unicode
    /// form the disk changed, is found where a file system that folds them finds it; and a copy
    /// is gone only when that lookup says the path is absent, never when the folder it was in was
    /// not looked into.
    pub(super) fn gone_from(&self, vault: &Path, walk: &VaultWalk) -> usize {
        self.files
            .iter()
            .filter(|(below, path)| {
                !walk.present.contains(below)
                    && !walk.may_still_hold(below)
                    && fs::symlink_metadata(vault.join(path)).is_err_and(|error| is_absent(&error))
            })
            .count()
    }

    /// Copies under a name agents load as their instructions, whether or not the vault still holds
    /// their note.
    pub(super) fn instructions(&self) -> Vec<String> {
        let mut found: Vec<String> = self
            .files
            .iter()
            .map(|(below, _)| below)
            .filter(|below| {
                let name = below
                    .rsplit_once('/')
                    .map_or(below.as_str(), |(_, name)| name);
                note_rule(name) == Some(SkipReason::AgentInstructions)
            })
            .cloned()
            .collect();
        found.sort_unstable();
        found
    }

    /// The folder was looked through and holds no copy.
    fn are_none(&self) -> bool {
        self.files.is_empty() && !self.partly_unread
    }
}
