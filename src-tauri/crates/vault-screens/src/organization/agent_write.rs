//! A write of an agent that is not asked about, judged as it is made: whether it would change the words
//! only the person writes, and what else does not fit in the document.

use std::path::Path;

use confined_files::{
    composed_name, folded_name, real_path, resolve_path, segments_below, where_it_leads,
};
use granted_vault::{GrantedVault, may_look_at};
use organization_documents::{DELIVERABLES_DIR, ORGANIZATION_DIR, WriteJudgement};

pub use organization_documents::{PlaceOfJobs, RULES_DIR};

use super::{CurrentText, judged};

pub enum AgentWrite {
    /// It lands outside both folders the person's words are in.
    OfAnotherPlace,
    /// It lands among the jobs a person taught, or takes one's place: no agent writes there, whatever it writes.
    OfATaughtJob { file: String },
    /// What stands in the document afterwards cannot be told, nor what becomes of the person's words.
    NotTold { file: String },
    Judged {
        /// Below the vault.
        file: String,
        judgement: WriteJudgement,
    },
}

/// `text_after` tells what stands in the file once the write is done, from what stands there now.
pub fn judge_agent_write(
    root_path: &str,
    file: &Path,
    text_after: impl FnOnce(Option<&str>) -> Option<String>,
) -> Result<AgentWrite, String> {
    let root = GrantedVault::named(root_path)?;
    if !may_look_at(file) {
        return Ok(AgentWrite::OfAnotherPlace);
    }
    let jobs = PlaceOfJobs::of(&root);
    if let Some(file) = jobs.and_then(|jobs| jobs.lands(file)) {
        return Ok(AgentWrite::OfATaughtJob { file });
    }
    let Some(file) = place_in_the_organization(&root, file) else {
        return Ok(AgentWrite::OfAnotherPlace);
    };
    let vault = root.open().map_err(|error| error.to_string())?;
    let current = CurrentText::read(&vault, &file);
    let now = match &current {
        CurrentText::Absent => None,
        CurrentText::Text(text) => Some(text.as_str()),
        CurrentText::Unreadable(_) => return Ok(AgentWrite::NotTold { file }),
    };
    let Some(text) = text_after(now) else {
        return Ok(match current {
            CurrentText::Absent => AgentWrite::OfAnotherPlace,
            _ => AgentWrite::NotTold { file },
        });
    };
    let judgement = judged(&vault, &file, &text, &current);
    Ok(AgentWrite::Judged { file, judgement })
}

/// The path below the vault as the disk spells it, past every link on the way. A program may take `gone/..`
/// for no step at all, where the disk finds nothing.
fn place_in_the_organization(root: &Path, file: &Path) -> Option<String> {
    let root = real_path(root).ok()?;
    let folded = resolve_path(&root, file);
    [file, &folded]
        .into_iter()
        .find_map(|file| below_the_vault(&root, &where_it_leads(file)?))
}

fn below_the_vault(root: &Path, lands: &Path) -> Option<String> {
    let mut names = segments_below(root, lands)?.into_iter();
    let first = folded_name(&names.next()?);
    let folder = [ORGANIZATION_DIR, DELIVERABLES_DIR];
    let folder = folder.into_iter().find(|folder| *folder == first)?;
    let rest: Vec<String> = names.collect();
    Some(composed_name(&format!("{folder}/{}", rest.join("/"))).to_string())
}

#[cfg(test)]
mod tests {
    use std::path::PathBuf;

    use confined_files::verbatim;
    use granted_vault::EnforcedScope;

    use super::*;

    const PERSON: &str = "---\ntype: role\ntitle: Mina\nsummary: S.\nclaims: []\n---\n\n## Summary\n\n## Open questions\n\n## My reading\n\nShe decides.\n";

    struct Folder {
        _outside: tempfile::TempDir,
        root: PathBuf,
        _scope: EnforcedScope,
    }

    impl Folder {
        fn new() -> Self {
            let outside = tempfile::tempdir().unwrap();
            let root = verbatim::canonicalize(outside.path())
                .unwrap()
                .join("vault");
            std::fs::create_dir_all(root.join("organization/roles")).unwrap();
            std::fs::create_dir_all(root.join("notes")).unwrap();
            std::fs::write(root.join("organization/roles/mina.md"), PERSON).unwrap();
            let scope = EnforcedScope::granting(std::slice::from_ref(&root));
            Self {
                _outside: outside,
                root,
                _scope: scope,
            }
        }

        fn refused(&self, file: &Path, after: &str) -> Option<Vec<String>> {
            let judged =
                judge_agent_write(self.root.to_str().unwrap(), file, |_| Some(after.into()));
            match judged.unwrap() {
                AgentWrite::Judged { judgement, file } => {
                    assert_eq!(file, "organization/roles/mina.md");
                    Some(judgement.refused.into_iter().map(|one| one.code).collect())
                }
                AgentWrite::OfAnotherPlace => None,
                AgentWrite::OfATaughtJob { file } => panic!("{file} is no job"),
                AgentWrite::NotTold { .. } => panic!("it can be told"),
            }
        }
    }

    #[cfg(unix)]
    #[test]
    fn the_person_s_words_are_found_however_the_way_to_them_is_spelled() {
        let folder = Folder::new();
        let changed = PERSON.replace("She decides.", "He decides.");
        std::os::unix::fs::symlink(
            folder.root.join("organization"),
            folder.root.parent().unwrap().join("a"),
        )
        .unwrap();
        let mut ways = vec![
            folder.root.join("organization/roles/mina.md"),
            folder.root.join("notes/../organization/roles/mina.md"),
            folder.root.join("gone/../organization/roles/mina.md"),
            folder.root.parent().unwrap().join("a/roles/mina.md"),
        ];
        // A disk that takes both spellings for one file.
        ways.extend(
            Some(folder.root.join("Organization/Roles/MINA.md")).filter(|way| way.exists()),
        );
        for way in ways {
            let codes = folder.refused(&way, &changed);
            assert!(
                codes.unwrap().contains(&"reading-changed".to_owned()),
                "{}",
                way.display()
            );
        }
    }

    #[test]
    fn a_write_beside_the_organization_is_not_judged_here() {
        let folder = Folder::new();
        for file in ["notes/a.md", "organization.md", "new/organization/a.md"] {
            assert_eq!(folder.refused(&folder.root.join(file), "x"), None, "{file}");
        }
        assert_eq!(
            folder.refused(Path::new("/tmp/organization/a.md"), "x"),
            None
        );
    }

    #[test]
    fn an_edit_nobody_can_work_out_is_told_as_one_only_where_words_may_stand() {
        let folder = Folder::new();
        let judge = |file: &str| {
            let file = folder.root.join(file);
            judge_agent_write(folder.root.to_str().unwrap(), &file, |_| None).unwrap()
        };
        assert!(matches!(
            judge("organization/roles/mina.md"),
            AgentWrite::NotTold { .. }
        ));
        assert!(matches!(
            judge("organization/roles/new.md"),
            AgentWrite::OfAnotherPlace
        ));
    }

    #[cfg(unix)]
    #[test]
    fn a_taught_job_is_told_before_what_is_written_however_it_is_named() {
        let folder = Folder::new();
        let root = &folder.root;
        std::fs::create_dir_all(root.join("organization/rules")).unwrap();
        std::fs::write(root.join("organization/rules/quotes.md"), "x").unwrap();
        let link = std::os::unix::fs::symlink::<PathBuf, PathBuf>;
        link(
            root.join("notes/a.md"),
            root.join("organization/rules/linked.md"),
        )
        .unwrap();
        link(root.join("organization/rules"), root.join("notes/jobs")).unwrap();
        let (gone, dangling) = ("organization/rules/gone.md", "notes/dangling.md");
        link(root.join(gone), root.join(dangling)).unwrap();
        let judge = |file: &str| {
            let read = |_: Option<&str>| panic!("{file} is not read");
            judge_agent_write(root.to_str().unwrap(), &root.join(file), read).unwrap()
        };
        for file in [
            "organization/rules/quotes.md",
            "organization/rules/new.md",
            "organization/rules/linked.md",
            "organization/Rules/New.MD",
            "notes/jobs/quotes.md",
            "notes/../organization/rules/quotes.md",
            "gone/../organization/rules/quotes.md",
            "notes/dangling.md",
        ] {
            assert!(
                matches!(judge(file), AgentWrite::OfATaughtJob { .. }),
                "{file}"
            );
        }
    }
}
