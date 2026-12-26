//! Whether a path the agent names lies in the folder of its work, through every link.

use std::path::{Component, Path, PathBuf};

use confined_files::{composed_name, real_path, resolve_path};

/// As many links as a path may lead through before it counts as one that leads nowhere.
const MOST_LINKS: usize = 40;

/// The folder of an agent's work under each name it goes by: as Git has it, and as the disk says it. Names are
/// compared composed, as one Korean name is spelled in two ways.
pub(crate) struct WorkFolder {
    folder: PathBuf,
    names: [PathBuf; 2],
}

/// Where a path that is written as one inside the folder leads.
enum Leads {
    Inside(PathBuf),
    Out(PathBuf),
    /// A link that leads to itself, or a place that cannot be read.
    Nowhere,
}

impl WorkFolder {
    pub(crate) fn of(folder: &Path) -> Self {
        let real = where_it_leads(folder).unwrap_or_else(|| folder.to_path_buf());
        let names = [folder, &real].map(|name| composed(&name.to_string_lossy()));
        let folder = folder.to_path_buf();
        Self { folder, names }
    }

    fn below(&self, path: &Path) -> Option<PathBuf> {
        let mut names = self.names.iter();
        let below = names.find_map(|folder| path.strip_prefix(folder).ok())?;
        Some(below.to_path_buf())
    }

    /// `None` for a path that is written as one outside the folder, or climbs. Nothing of such a path is
    /// looked up on the disk; of any other, only where its links lead.
    fn leads(&self, path: &str) -> Option<Leads> {
        let written = composed(path);
        if written
            .components()
            .any(|part| part == Component::ParentDir)
        {
            return None;
        }
        let below = if written.is_relative() {
            written
        } else {
            self.below(&written)?
        };
        // The name as it was given: a disk may know only one of its spellings.
        let real = where_it_leads(&self.folder.join(path));
        Some(match real {
            None => Leads::Nowhere,
            Some(real) if self.below(&composed(&real.to_string_lossy())).is_none() => {
                Leads::Out(real)
            }
            Some(_) => Leads::Inside(below),
        })
    }

    pub(crate) fn holds(&self, path: &str) -> bool {
        Path::new(path).is_absolute() && matches!(self.leads(path), Some(Leads::Inside(_)))
    }

    /// From the folder, or the whole path to where it leads outside.
    pub(crate) fn name(&self, file: &str) -> String {
        match self.leads(file) {
            Some(Leads::Inside(name)) if !name.as_os_str().is_empty() => {
                name.to_string_lossy().into_owned()
            }
            Some(Leads::Out(real)) => real.to_string_lossy().into_owned(),
            _ => file.to_owned(),
        }
    }
}

/// Through every link, of which the last may lead to what is not there yet: a write would make it there.
fn where_it_leads(path: &Path) -> Option<PathBuf> {
    let mut path = path.to_path_buf();
    for _ in 0..MOST_LINKS {
        let mut missing = Vec::new();
        let mut there = path.as_path();
        let real = loop {
            if let Ok(real) = real_path(there) {
                break real;
            }
            if there.is_symlink() {
                let link = std::fs::read_link(there).ok()?;
                let parent = real_path(there.parent()?).ok()?;
                break parent.join(link);
            }
            missing.push(there.file_name()?.to_owned());
            there = there.parent()?;
        };
        let is_a_link = there.is_symlink() && real_path(there).is_err();
        let whole = missing
            .iter()
            .rev()
            .fold(real, |path, name| path.join(name));
        if !is_a_link {
            return Some(whole);
        }
        path = resolve_path(Path::new("/"), &whole);
    }
    None
}

fn composed(path: &str) -> PathBuf {
    PathBuf::from(composed_name(path).into_owned())
}

#[cfg(test)]
mod tests;
