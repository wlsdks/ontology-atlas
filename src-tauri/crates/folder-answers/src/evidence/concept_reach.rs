//! What a concept stands for as a place in the code: itself and all it contains. The app and the MCP server
//! both ask this, so that a person and an agent are told the same of a place.

use std::collections::{HashMap, HashSet};

use answer_format::whitespace::trim;
use open_folder::{ConceptRow, DocumentRow};

use super::{EvidenceRows, SourceChoice};

/// A concept with every one it contains, through any number of steps.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ConceptReach {
    /// The slugs of their notes.
    pub notes: HashSet<String>,
    /// The code they cite or name in their text, each in its source; the concept's own first.
    pub paths: Vec<(usize, String)>,
    /// What the concept cites itself: its `path` and the paths in its list.
    pub cites: Vec<(usize, String)>,
    /// Where the code of any of them lies.
    pub sources: HashSet<usize>,
}

impl EvidenceRows {
    /// By each of `slugs`, of a note's file or as the note states it. One that is no concept with a note of
    /// its own is left out. O(notes + relations + what the concepts found contain).
    pub fn reach_of(
        &self,
        choice: &SourceChoice,
        slugs: &[String],
    ) -> HashMap<String, ConceptReach> {
        if slugs.is_empty() {
            return HashMap::new();
        }
        let sources = self.note_sources(choice);
        let cited = self.cited_paths();
        let notes: HashMap<&str, &DocumentRow> = self
            .notes
            .iter()
            .map(|note| (&*note.slug, &**note))
            .collect();
        let own = || self.concepts.iter().filter(|row| row.has_own_document);
        let by_id: HashMap<&str, &ConceptRow> = own().map(|row| (&*row.id, &**row)).collect();
        let by_note: HashMap<&str, &ConceptRow> = own().map(|row| (&*row.source, &**row)).collect();
        let stated: HashMap<&str, &ConceptRow> = own()
            .filter_map(|row| {
                let slug = notes.get(&*row.source)?.frontmatter.text("slug")?;
                Some((trim(slug), &**row))
            })
            .collect();
        let mut contained: HashMap<&str, Vec<&str>> = HashMap::new();
        for relation in &self.contains {
            let of_it = contained.entry(&relation.from).or_default();
            of_it.push(&relation.to);
        }
        let reach = |asked: &ConceptRow| {
            let mut reach = ConceptReach::default();
            let mut named = HashSet::new();
            let mut waiting = vec![&*asked.id];
            while let Some(id) = waiting.pop() {
                let Some(row) = by_id.get(id) else {
                    continue;
                };
                if !reach.notes.insert(row.source.to_string()) {
                    continue;
                }
                waiting.extend(contained.get(id).into_iter().flatten());
                let Some(note) = notes.get(&*row.source) else {
                    continue;
                };
                let source = sources.of(&row.source);
                reach.sources.insert(source);
                if reach.notes.len() == 1 {
                    let own = note.frontmatter.text("path").map(trim);
                    let by_itself = own.into_iter().chain(cited.path_entries(&note.frontmatter));
                    reach
                        .cites
                        .extend(by_itself.map(|path| (source, path.to_string())));
                }
                let cited = cited.cited_by(&row.source, &note.frontmatter);
                let in_text = note.files_named.iter().map(ToString::to_string);
                let paths = cited.into_iter().chain(in_text).map(|path| (source, path));
                reach
                    .paths
                    .extend(paths.filter(|path| named.insert(path.clone())));
            }
            reach
        };
        let found = slugs.iter().filter_map(|slug| {
            let row = by_note
                .get(slug.as_str())
                .or_else(|| stated.get(slug.as_str()))?;
            Some((slug.clone(), reach(row)))
        });
        found.collect()
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::{around, rows};
    use super::*;

    const MAP: [(&str, &str); 4] = [
        (
            "domains/money.md",
            "---\nkind: domain\ntitle: Money\ncapabilities:\n  - capabilities/pay\n---\n",
        ),
        (
            "capabilities/pay.md",
            "---\nkind: capability\ntitle: Pay\ndomain: domains/money\npath: src/pay.ts\nelements:\n  - elements/card\n  - src/coin.ts\n---\nSee `src/text.ts`.\n",
        ),
        (
            "elements/card.md",
            "---\nkind: element\ntitle: Card\npath: src/card.ts\n---\n",
        ),
        (
            "capabilities/post.md",
            "---\nkind: capability\ntitle: Post\nslug: capabilities/mail\n---\n",
        ),
    ];

    #[test]
    fn a_concept_stands_for_its_code_and_for_that_of_all_it_contains() {
        let asked = [
            "domains/money",
            "capabilities/pay",
            "capabilities/mail",
            "capabilities/gone",
        ];
        let asked = asked.map(str::to_string);
        let reach = rows(&MAP).reach_of(&around(), &asked);
        let money = &reach["domains/money"];
        let notes = ["domains/money", "capabilities/pay", "elements/card"];
        assert_eq!(money.notes, HashSet::from(notes.map(str::to_string)));
        let mut paths: Vec<&str> = money.paths.iter().map(|(_, path)| path.as_str()).collect();
        paths.sort_unstable();
        assert_eq!(
            paths,
            ["src/card.ts", "src/coin.ts", "src/pay.ts", "src/text.ts"]
        );
        assert_eq!(money.cites, []);
        let cites = reach["capabilities/pay"].cites.iter();
        let cites: Vec<&str> = cites.map(|(_, path)| path.as_str()).collect();
        assert_eq!(cites, ["src/pay.ts", "src/coin.ts"]);
        assert_eq!(reach["capabilities/mail"].paths, []);
        assert!(!reach.contains_key("capabilities/gone"));
    }
}
