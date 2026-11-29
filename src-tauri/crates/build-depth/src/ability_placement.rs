//! Where every ability the survey lists sits on the map:
//! - `Node`: a capability or element whose `path:` is its file and which names it (or is the
//!   file's only ability);
//! - `Named`: a capability or element whose title names it, or whose body names it in code form
//!   (`list`, `--force`, its `path:Lline`); a family or module API when half its members are named
//!   that way. A word in passing ("users list invoices") places nothing;
//! - `Excluded`: one line in the project's `## Uncertainty` or `## Excludes` that points at
//!   exactly this ability, by its `path:Lline` or its exact name, and says why. A line that names
//!   several abilities excludes none of them.
//!
//! Domains and the project do not place an ability: a word in a domain sentence is not a node a
//! reader finds.

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;

use regex::Regex;
use repository_survey::{AbilityKind, AbilityRow};
use vault_document::LoadedDocument;

use crate::line_cites::pattern;
use crate::name_matching::{
    cites_evidence, code_tokens, exactly_named, flag_named, gives_reason, named_in_code, says,
    title_names, FoldedText, RowNames,
};
use crate::node_fields::{kind_of, node_path, project_of, section_of};

/// A line of the project's Uncertainty that is a `Not mapped yet` line: the summary or one area.
pub(crate) static NOT_MAPPED_LINE: LazyLock<Regex> =
    LazyLock::new(|| pattern(r"(?i-u)^\s*(?:[-*+]\s+)?Not mapped yet:"));

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Placement {
    Node,
    Named,
    Excluded,
    Unplaced,
}

struct NamingNode<'a> {
    path: Option<String>,
    title: FoldedText<'a>,
    /// Borrowed from a document that remembers its body; read for this placement otherwise.
    body: FoldedText<'a>,
    tokens: HashSet<String>,
}

fn is_member_kind(kind: AbilityKind) -> bool {
    matches!(kind, AbilityKind::Family | AbilityKind::Api)
}

fn names(node: &NamingNode<'_>, names: &RowNames<'_>) -> bool {
    if title_names(&node.title, names) || named_in_code(&node.body, names, &node.tokens) {
        return true;
    }
    let row = names.row;
    match row.kind {
        AbilityKind::Flags => {
            (!row.name.starts_with("--") && node.tokens.contains(&row.name))
                || names
                    .members
                    .iter()
                    .filter(|member| flag_named(&node.body, member))
                    .count()
                    * 2
                    >= names.members.len().max(2)
        }
        AbilityKind::Executable => {
            let folder = row.path.rsplit_once('/').map_or(".", |(folder, _)| folder);
            node.body.as_str().contains(folder)
        }
        _ => false,
    }
}

/// The rows the project's lines exclude, by index into `abilities`.
fn excluded_rows(documents: &[LoadedDocument], abilities: &[RowNames<'_>]) -> HashSet<usize> {
    let mut excluded = HashSet::new();
    let Some(project) = project_of(documents) else {
        return excluded;
    };
    let Ok(body) = project.body() else {
        return excluded;
    };
    let text = format!(
        "{}\n{}",
        section_of(&body, "Uncertainty"),
        section_of(&body, "Excludes")
    );
    for line in text
        .split('\n')
        .filter(|line| !line.trim().is_empty() && !NOT_MAPPED_LINE.is_match(line))
    {
        let tokens = code_tokens(line);
        let cited: Vec<usize> = (0..abilities.len())
            .filter(|at| {
                abilities
                    .get(*at)
                    .is_some_and(|names| cites_evidence(line, &names.row.evidence))
            })
            .collect();
        let pointed: Vec<usize> = if cited.is_empty() {
            let folded = FoldedText::new(line);
            (0..abilities.len())
                .filter(|at| {
                    abilities.get(*at).is_some_and(|names| {
                        named_in_code(&folded, names, &tokens) || exactly_named(line, names.row)
                    })
                })
                .collect()
        } else {
            cited
        };
        if let [only] = pointed.as_slice() {
            if let Some(names) = abilities.get(*only) {
                if gives_reason(line, &[names.row]) {
                    excluded.insert(*only);
                }
            }
        }
    }
    excluded
}

/// The placement of each of `abilities`, in the order given.
pub(crate) fn place_abilities(
    documents: &[LoadedDocument],
    abilities: &[AbilityRow],
) -> Vec<Placement> {
    let nodes: Vec<NamingNode<'_>> = documents
        .iter()
        .filter(|document| matches!(kind_of(document), "capability" | "element"))
        .map(|document| {
            let body = document.body().unwrap_or_default();
            NamingNode {
                path: node_path(document),
                title: FoldedText::new(document.frontmatter().text("title").unwrap_or("")),
                tokens: code_tokens(&body),
                body: FoldedText::new(body),
            }
        })
        .collect();
    let rows: Vec<RowNames<'_>> = abilities.iter().map(RowNames::of).collect();
    let excluded = excluded_rows(documents, &rows);
    let mut in_file: HashMap<&str, usize> = HashMap::new();
    for row in abilities {
        *in_file.entry(row.path.as_str()).or_insert(0) += 1;
    }
    abilities
        .iter()
        .zip(&rows)
        .enumerate()
        .map(|(at, (row, names_of_row))| {
            let rest = if excluded.contains(&at) {
                Placement::Excluded
            } else {
                Placement::Unplaced
            };
            if is_member_kind(row.kind) {
                let members = &names_of_row.member_words;
                let named = members
                    .iter()
                    .filter(|(member, word)| {
                        nodes
                            .iter()
                            .any(|node| node.tokens.contains(*member) || says(&node.title, word))
                    })
                    .count();
                let by_code = nodes
                    .iter()
                    .any(|node| named_in_code(&node.body, names_of_row, &node.tokens));
                return if named * 2 >= members.len() || by_code {
                    Placement::Named
                } else {
                    rest
                };
            }
            let only_one_here = in_file.get(row.path.as_str()).copied() == Some(1);
            if nodes.iter().any(|node| {
                node.path.as_deref() == Some(row.path.as_str())
                    && (only_one_here || names(node, names_of_row))
            }) {
                Placement::Node
            } else if nodes.iter().any(|node| names(node, names_of_row)) {
                Placement::Named
            } else {
                rest
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::name_matching::folds;
    use confined_files::VaultRoot;
    use vault_document::{DocumentCache, LoadedVault};

    #[test]
    #[allow(
        clippy::disallowed_methods,
        reason = "a test plants the vault the placement reads"
    )]
    fn each_title_and_body_is_folded_once_however_many_abilities_are_placed() {
        let scene = tempfile::tempdir().expect("temp dir");
        let vault = scene.path().canonicalize().expect("real");
        std::fs::create_dir_all(vault.join("capabilities")).expect("folder");
        for at in 0..5 {
            std::fs::write(
                vault.join(format!("capabilities/c{at}.md")),
                format!(
                    "---\nkind: capability\ntitle: C{at}\npath: src/c{at}.ts\n---\nRuns `--member-{at}-0` and the Dry Run {at} flag.\n"
                ),
            )
            .expect("node");
        }
        let loaded = LoadedVault::load(
            &VaultRoot::open(&vault).expect("vault root"),
            &DocumentCache::new(),
        )
        .expect("vault");
        let mut abilities = Vec::new();
        for at in 0..10 {
            abilities.push(AbilityRow::at(
                AbilityKind::Flag,
                &format!("--dry-run-{at}"),
                "src/cli.ts",
                at + 1,
            ));
            let mut group = AbilityRow::at(
                AbilityKind::Flags,
                &format!("group{at}"),
                "src/f.ts",
                at + 1,
            );
            group.members = Some(
                (0..4)
                    .map(|member| format!("--member-{at}-{member}"))
                    .collect(),
            );
            abilities.push(group);
        }
        let before = folds();
        let placed = place_abilities(loaded.documents(), &abilities);
        assert_eq!(folds() - before, 10, "five titles and five bodies");
        assert_eq!(
            placed
                .iter()
                .filter(|placed| **placed == Placement::Named)
                .count(),
            5,
            "the five flags whose words a body says"
        );
    }
}
