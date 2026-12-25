//! A tool's write to a wiki page, judged on the text it would leave before a person or the app
//! allows it. The text is the tool's whole `content`, or the page now with one `old_string`
//! replaced, as the edit tool replaces it; anything else gives no verdict rather than a wrong one.
//! The folder is asked only for what the page needs: its sources when it cites one, its concepts
//! when `describes:` names one, so a write that needs neither reads nothing of the folder.

use std::collections::HashSet;

use serde::Serialize;
use vault_document::Document;

use crate::concept_index::{ConceptEntry, ConceptIndex};
use crate::page_check::check_page;
use crate::problem::Problem;
use crate::wiki_template::{WIKI_DIR, cited_sources};

/// What a file-writing tool asks to do: write `content` whole, or replace `old_string` with
/// `new_string` (every one with `replace_all`). A key whose value is not text is absent.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct ToolWrite<'a> {
    pub content: Option<&'a str>,
    pub old_string: Option<&'a str>,
    pub new_string: Option<&'a str>,
    pub replace_all: bool,
}

/// The page as it is now, as the caller knows it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PageNow {
    /// The caller holds the text (`None` for a page that does not exist yet); it is used as given,
    /// for a whole-file write too, so a pass judges against its own view of the folder.
    Held(Option<String>),
    /// Read through the folder for an edit; a whole-file write needs no current text and reads none.
    InFolder,
}

/// One document of the folder, owned, for the `describes:` index.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConceptRecord {
    /// Vault-relative, without `.md`.
    pub slug: String,
    pub kind: Option<String>,
    /// The document's own frontmatter `slug:`.
    pub alias: Option<String>,
}

/// What a page write is judged against, read only when the page needs it.
pub trait PageFolder {
    type Error;
    /// Whether two folder names at the top of the vault open one folder; `None` when that cannot be
    /// told.
    fn is_one_folder(&mut self, name: &str, other: &str) -> Option<bool>;
    /// The page's text now; `None` when no file is there.
    fn page_text(&mut self, path: &str) -> Result<Option<String>, Self::Error>;
    /// Every raw source path of the folder, so a citation naming a missing file is reported; `None`
    /// when not all of them could be listed.
    fn source_paths(&mut self) -> Result<Option<HashSet<String>>, Self::Error>;
    /// Every document of the folder, wiki pages included, so a `describes:` entry naming no concept
    /// is reported.
    fn concepts(&mut self) -> Result<Vec<ConceptRecord>, Self::Error>;
}

/// A page write's verdict. `before` is the page it replaces, `None` for a new page or a whole-file
/// write judged without reading it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PageWriteVerdict {
    /// Vault-relative `wiki/<slug>.md`.
    pub path: String,
    pub ok: bool,
    pub problems: Vec<Problem>,
    pub text: String,
    pub before: Option<String>,
}

/// Where a write lands in the wiki folder, by its spelling alone.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WikiPagePath {
    /// Vault-relative `wiki/<slug>.md`, without the empty and `.` steps the request may hold.
    pub page: String,
    /// The folder as the request spells it, when that differs from `wiki` in letter case.
    other_case: Option<String>,
}

impl WikiPagePath {
    /// Whether the page is the wiki's. A folder in another letter case is the wiki only where the
    /// disk opens one folder by both names; `None` when the folder cannot say.
    pub fn is_in_wiki<F: PageFolder>(&self, folder: &mut F) -> Option<bool> {
        match &self.other_case {
            None => Some(true),
            Some(name) => folder.is_one_folder(name, WIKI_DIR),
        }
    }
}

/// The page when `file_path` is a Markdown file (`.md` in any letter case) under the wiki folder of
/// `vault_root`. A path with `..` in it names none: what it opens depends on links.
pub fn wiki_page_path_of(file_path: &str, vault_root: &str) -> Option<WikiPagePath> {
    let root = vault_root.trim_end_matches('/');
    if file_path.is_empty() || vault_root.is_empty() {
        return None;
    }
    let relative = file_path.strip_prefix(root)?.strip_prefix('/')?;
    let mut steps = relative
        .split('/')
        .filter(|step| !matches!(*step, "" | "."));
    let folder = steps.next()?;
    let below: Vec<&str> = steps.collect();
    let name = below.last()?.to_ascii_lowercase();
    if folder.to_lowercase() != WIKI_DIR || below.contains(&"..") || !name.ends_with(".md") {
        return None;
    }
    Some(WikiPagePath {
        page: format!("{WIKI_DIR}/{}", below.join("/")),
        other_case: (folder != WIKI_DIR).then(|| folder.to_string()),
    })
}

/// The text the tool would leave on disk, or `None` when it cannot be known: an edit of a page that
/// does not exist, an anchor that is not there, or one that is there more than once without
/// `replace_all`. The new text is literal. An empty `new_string` also takes the line break after an
/// `old_string` that does not end in one, as the edit tool does.
pub fn proposed_page_text(write: &ToolWrite<'_>, current: Option<&str>) -> Option<String> {
    if let Some(whole) = write.content {
        return Some(whole.to_string());
    }
    let (old, new) = (write.old_string?, write.new_string?);
    let current = current?;
    if old.is_empty() {
        return current.is_empty().then(|| new.to_string());
    }
    let matches = current.matches(old).count();
    if matches == 0 || matches > 1 && !write.replace_all {
        return None;
    }
    let with_break = format!("{old}\n");
    let target = if new.is_empty() && !old.ends_with('\n') && current.contains(&with_break) {
        with_break.as_str()
    } else {
        old
    };
    Some(if write.replace_all {
        current.replace(target, new)
    } else {
        current.replacen(target, new, 1)
    })
}

/// Judges a write to `path` (`wiki/<slug>.md`): `None` when the text it would leave cannot be known.
/// The folder's sources are read only when the page cites one, its concepts only when `describes:`
/// lists one: without either the page's findings are the same.
pub fn judge_page_write<F: PageFolder>(
    path: &str,
    write: &ToolWrite<'_>,
    now: PageNow,
    folder: &mut F,
) -> Result<Option<PageWriteVerdict>, F::Error> {
    let before = match now {
        PageNow::Held(text) => text,
        PageNow::InFolder if write.content.is_some() => None,
        PageNow::InFolder => folder.page_text(path)?,
    };
    let Some(text) = proposed_page_text(write, before.as_deref()) else {
        return Ok(None);
    };
    let known = if cited_sources(&text).is_empty() {
        None
    } else {
        folder.source_paths()?
    };
    let describes_any = Document::from_text(&text)
        .frontmatter()
        .list("describes")
        .is_some_and(|entries| !entries.is_empty());
    let records = if describes_any {
        folder.concepts()?
    } else {
        Vec::new()
    };
    let concepts = describes_any.then(|| {
        ConceptIndex::new(records.iter().map(|record| ConceptEntry {
            slug: &record.slug,
            kind: record.kind.as_deref(),
            alias: record.alias.as_deref(),
        }))
    });
    let problems = check_page(&text, known.as_ref(), concepts.as_ref()).problems;
    Ok(Some(PageWriteVerdict {
        path: path.to_string(),
        ok: problems.is_empty(),
        problems,
        text,
        before,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::problem::{Detail, Values};

    const ROOT: &str = "/Users/probe/Ontology Atlas/launch";
    const GOOD: &str = "---\ntitle: Plan\ncreated_by: human\ncompiled_at: 2026-01-01T00:00:00Z\nsources:\n  - sources/plan.pdf\nsource_hash:\n  sources/plan.pdf: abc\nstatus: draft\nsummary: A plan.\n---\n\n## Summary\n\nx\n\n## Facts\n\n- A claim. [[src:sources/plan.pdf#p1]]\n\n## Decisions\n\n## Open questions\n\n## Not in sources\n";

    /// A folder that counts what it was asked for.
    #[derive(Default)]
    struct Folder {
        page: Option<String>,
        sources: Vec<&'static str>,
        concepts: Vec<(&'static str, Option<&'static str>)>,
        folds_case: Option<bool>,
        asked: Vec<&'static str>,
    }

    impl PageFolder for Folder {
        type Error = ();
        fn is_one_folder(&mut self, name: &str, other: &str) -> Option<bool> {
            self.asked.push("folder");
            self.folds_case
                .map(|folds| folds && name.eq_ignore_ascii_case(other))
        }
        fn page_text(&mut self, _path: &str) -> Result<Option<String>, ()> {
            self.asked.push("page");
            Ok(self.page.clone())
        }
        fn source_paths(&mut self) -> Result<Option<HashSet<String>>, ()> {
            self.asked.push("sources");
            let paths = self.sources.iter().map(|path| (*path).to_string());
            Ok(Some(paths.collect()))
        }
        fn concepts(&mut self) -> Result<Vec<ConceptRecord>, ()> {
            self.asked.push("concepts");
            Ok(self
                .concepts
                .iter()
                .map(|(slug, kind)| ConceptRecord {
                    slug: (*slug).to_string(),
                    kind: kind.map(str::to_string),
                    alias: None,
                })
                .collect())
        }
    }

    fn folder() -> Folder {
        Folder {
            page: Some(GOOD.to_string()),
            sources: vec!["sources/plan.pdf"],
            concepts: vec![
                ("capabilities/login", Some("capability")),
                ("wiki/plan", None),
            ],
            ..Folder::default()
        }
    }

    fn whole(text: &str) -> ToolWrite<'_> {
        ToolWrite {
            content: Some(text),
            ..ToolWrite::default()
        }
    }

    fn edit<'a>(old: &'a str, new: &'a str, replace_all: bool) -> ToolWrite<'a> {
        ToolWrite {
            old_string: Some(old),
            new_string: Some(new),
            replace_all,
            ..ToolWrite::default()
        }
    }

    fn codes(verdict: &PageWriteVerdict) -> Vec<&str> {
        verdict
            .problems
            .iter()
            .map(|problem| problem.code.as_str())
            .collect()
    }

    /// The page a path names below the root, when its spelling alone settles it.
    fn page_at(path: &str) -> Option<String> {
        wiki_page_path_of(&format!("{ROOT}/{path}"), ROOT).map(|found| found.page)
    }

    #[test]
    fn names_a_markdown_file_under_wiki_and_nothing_else() {
        assert_eq!(page_at("wiki/plan.md").as_deref(), Some("wiki/plan.md"));
        assert_eq!(
            page_at("wiki/deep/plan.md").as_deref(),
            Some("wiki/deep/plan.md")
        );
        for outside in [
            "sources/plan.pdf",
            "capabilities/x.md",
            "wikis/plan.md",
            "wiki",
            "wiki.md",
            "wiki/plan.pdf",
        ] {
            assert_eq!(page_at(outside), None, "{outside}");
        }
        let page = format!("{ROOT}/wiki/plan.md");
        assert!(wiki_page_path_of(&page, &format!("{ROOT}/")).is_some());
        assert_eq!(wiki_page_path_of("/elsewhere/wiki/plan.md", ROOT), None);
        assert_eq!(
            wiki_page_path_of(&format!("{ROOT}x/wiki/plan.md"), ROOT),
            None
        );
        assert_eq!(wiki_page_path_of("", ROOT), None);
        assert_eq!(wiki_page_path_of(&page, ""), None);
    }

    #[test]
    fn another_spelling_of_a_page_names_the_same_page() {
        for (asked, page) in [
            ("/wiki/plan.md", "wiki/plan.md"),
            ("./wiki/plan.md", "wiki/plan.md"),
            ("wiki//deep/./plan.md", "wiki/deep/plan.md"),
            ("wiki/plan.MD", "wiki/plan.MD"),
        ] {
            assert_eq!(page_at(asked).as_deref(), Some(page), "{asked}");
        }
    }

    #[test]
    fn a_path_that_climbs_names_no_page() {
        for asked in [
            "wiki/../plan.md",
            "wiki/deep/../../plan.md",
            "wiki/deep/../plan.md",
            "notes/../wiki/plan.md",
        ] {
            assert_eq!(page_at(asked), None, "{asked}");
        }
    }

    #[test]
    fn a_folder_in_another_letter_case_is_the_wiki_only_when_the_folder_says_so() {
        let found = wiki_page_path_of(&format!("{ROOT}/Wiki/plan.md"), ROOT).unwrap();
        assert_eq!(found.page, "wiki/plan.md");
        for says in [Some(true), Some(false), None] {
            let mut folder = Folder {
                folds_case: says,
                ..Folder::default()
            };
            assert_eq!(found.is_in_wiki(&mut folder), says);
        }
        let plain = wiki_page_path_of(&format!("{ROOT}/wiki/plan.md"), ROOT).unwrap();
        let mut folder = Folder::default();
        assert_eq!(plain.is_in_wiki(&mut folder), Some(true));
        assert!(folder.asked.is_empty());
    }

    #[test]
    fn a_single_edit_needs_its_anchor_exactly_once_and_replace_all_takes_every_one() {
        assert_eq!(
            proposed_page_text(&edit("a", "b", true), Some("a-a")).as_deref(),
            Some("b-b")
        );
        assert_eq!(
            proposed_page_text(&edit("a", "b", false), Some("a-a")),
            None
        );
        assert_eq!(
            proposed_page_text(&edit("a", "b", false), Some("x-a")).as_deref(),
            Some("x-b")
        );
        assert_eq!(
            proposed_page_text(&edit("not there", "x", false), Some(GOOD)),
            None
        );
        assert_eq!(proposed_page_text(&edit("a", "b", false), None), None);
        assert_eq!(
            proposed_page_text(&edit("", "new", false), Some("")).as_deref(),
            Some("new")
        );
        assert_eq!(proposed_page_text(&edit("", "new", false), Some("x")), None);
        assert_eq!(proposed_page_text(&ToolWrite::default(), Some("x")), None);
    }

    #[test]
    fn the_new_text_is_literal() {
        assert_eq!(
            proposed_page_text(&edit("a", "$&$'$`$$", false), Some("xay")).as_deref(),
            Some("x$&$'$`$$y")
        );
        assert_eq!(
            proposed_page_text(&edit("a", "[$&]", true), Some("a-a")).as_deref(),
            Some("[$&]-[$&]")
        );
    }

    #[test]
    fn an_empty_new_string_also_takes_the_line_break_after_old_string() {
        let cases = [
            (" JOIN", "", false, "a JOIN\nb\n", "ab\n"),
            ("x", "", true, "x\nyx\n x", "y x"),
            ("a\n", "", false, "a\n\nb", "\nb"),
            ("a", "", false, "xay", "xy"),
            (" JOIN", "X", false, "a JOIN\nb", "aX\nb"),
        ];
        for (old, new, all, current, expected) in cases {
            assert_eq!(
                proposed_page_text(&edit(old, new, all), Some(current)).as_deref(),
                Some(expected),
                "{old:?} -> {new:?} in {current:?}"
            );
        }
    }

    #[test]
    fn a_whole_file_write_is_judged_as_given_and_reads_nothing_of_a_page_that_cites_nothing() {
        let mut folder = folder();
        let bare = GOOD.replace(" [[src:sources/plan.pdf#p1]]", "");
        let verdict = judge_page_write(
            "wiki/plan.md",
            &whole(&bare),
            PageNow::InFolder,
            &mut folder,
        )
        .unwrap()
        .unwrap();
        assert_eq!(codes(&verdict), ["uncited-fact"]);
        assert_eq!(verdict.before, None);
        assert_eq!(verdict.text, bare);
        assert!(folder.asked.is_empty(), "asked {:?}", folder.asked);

        let verdict =
            judge_page_write("wiki/plan.md", &whole(GOOD), PageNow::InFolder, &mut folder)
                .unwrap()
                .unwrap();
        assert!(verdict.ok, "{:?}", verdict.problems);
        assert_eq!(folder.asked, ["sources"]);
    }

    #[test]
    fn an_edit_is_applied_to_the_page_now_before_judging() {
        let mut folder = folder();
        let verdict = judge_page_write(
            "wiki/plan.md",
            &edit(" [[src:sources/plan.pdf#p1]]", ".", false),
            PageNow::InFolder,
            &mut folder,
        )
        .unwrap()
        .unwrap();
        assert!(!verdict.ok);
        assert!(codes(&verdict).contains(&"uncited-fact"));
        assert_eq!(verdict.before.as_deref(), Some(GOOD));
        assert_eq!(folder.asked, ["page"]);
    }

    #[test]
    fn an_edit_of_a_page_that_is_not_there_gives_no_verdict() {
        let mut folder = Folder::default();
        let verdict = judge_page_write(
            "wiki/plan.md",
            &edit("a", "b", false),
            PageNow::InFolder,
            &mut folder,
        );
        assert_eq!(verdict, Ok(None));
    }

    #[test]
    fn a_held_page_is_used_as_given_and_the_folder_page_is_not_read() {
        let mut folder = folder();
        let verdict = judge_page_write(
            "wiki/plan.md",
            &whole(GOOD),
            PageNow::Held(Some("held".to_string())),
            &mut folder,
        )
        .unwrap()
        .unwrap();
        assert_eq!(verdict.before.as_deref(), Some("held"));
        assert!(!folder.asked.contains(&"page"));
        let none = judge_page_write(
            "wiki/plan.md",
            &edit("a", "b", false),
            PageNow::Held(None),
            &mut folder,
        );
        assert_eq!(none, Ok(None));
    }

    #[test]
    fn a_cited_source_the_folder_lacks_is_named() {
        let mut folder = Folder {
            sources: Vec::new(),
            ..folder()
        };
        let verdict =
            judge_page_write("wiki/plan.md", &whole(GOOD), PageNow::InFolder, &mut folder)
                .unwrap()
                .unwrap();
        assert_eq!(codes(&verdict), ["citation-target-missing"]);
    }

    #[test]
    fn a_page_with_a_citation_broken_over_two_lines_is_not_fit_to_be_written_unasked() {
        let broken = GOOD.replace("plan.pdf#p1]]", "plan.pdf\n  #p1]]");
        let verdict = judge_page_write(
            "wiki/plan.md",
            &whole(&broken),
            PageNow::InFolder,
            &mut folder(),
        )
        .unwrap()
        .unwrap();
        assert!(!verdict.ok);
        assert_eq!(codes(&verdict), ["bad-citation"]);
    }

    #[test]
    fn a_kind_is_refused_and_describes_names_are_judged_against_the_folder() {
        let mut folder = folder();
        let kind = GOOD.replace("---\ntitle:", "---\nkind: capability\ntitle:");
        let verdict = judge_page_write(
            "wiki/plan.md",
            &whole(&kind),
            PageNow::InFolder,
            &mut folder,
        )
        .unwrap()
        .unwrap();
        assert!(codes(&verdict).contains(&"kind-present"));

        let linked = |slug: &str| {
            GOOD.replace(
                "status: draft",
                &format!("status: draft\ndescribes:\n  - {slug}"),
            )
        };
        let fits = linked("capabilities/login");
        let verdict = judge_page_write(
            "wiki/plan.md",
            &whole(&fits),
            PageNow::InFolder,
            &mut folder,
        )
        .unwrap()
        .unwrap();
        assert!(verdict.ok, "{:?}", verdict.problems);
        assert!(folder.asked.contains(&"concepts"));
        for slug in ["capabilities/gone", "wiki/plan"] {
            let text = linked(slug);
            let verdict = judge_page_write(
                "wiki/plan.md",
                &whole(&text),
                PageNow::InFolder,
                &mut folder,
            )
            .unwrap()
            .unwrap();
            assert_eq!(codes(&verdict), ["describes-target-missing"]);
            assert_eq!(
                verdict.problems[0].detail,
                Some(Detail {
                    key: "describes-target-missing",
                    values: Some(Values(vec![("target", slug.to_string())])),
                })
            );
        }
    }

    #[test]
    fn a_folder_that_cannot_be_read_fails_the_judgement() {
        struct Broken;
        impl PageFolder for Broken {
            type Error = &'static str;
            fn is_one_folder(&mut self, _name: &str, _other: &str) -> Option<bool> {
                None
            }
            fn page_text(&mut self, _: &str) -> Result<Option<String>, Self::Error> {
                Err("page")
            }
            fn source_paths(&mut self) -> Result<Option<HashSet<String>>, Self::Error> {
                Err("sources")
            }
            fn concepts(&mut self) -> Result<Vec<ConceptRecord>, Self::Error> {
                Err("concepts")
            }
        }
        let asked = judge_page_write(
            "wiki/plan.md",
            &edit("a", "b", false),
            PageNow::InFolder,
            &mut Broken,
        );
        assert_eq!(asked, Err("page"));
        let asked = judge_page_write("wiki/plan.md", &whole(GOOD), PageNow::InFolder, &mut Broken);
        assert_eq!(asked, Err("sources"));
    }
}
