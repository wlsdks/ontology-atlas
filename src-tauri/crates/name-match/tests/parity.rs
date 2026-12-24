//! The crate against the app's TypeScript matchers on a frozen corpus they answered: every query's
//! order, score, matched field and text, totals per kind, project ranking, the Hangul match range,
//! the near-title check, and which concepts the INDEX filter and which documents the documents
//! tree filter keep. The four answers where a name spaces the query otherwise are this crate's own:
//! TypeScript never found those names.

use std::collections::{BTreeMap, HashSet};

use name_match::{
    DEFAULT_MIN_SCORE, DocumentIndex, MatchField, OntologyIndex, ProjectIndex, SearchDocument,
    SearchFilter, SearchNode, SearchProject, SimilarNodeCandidate, find_hangul_match,
    find_similar_node_by_title, normalize_for_match,
};
use serde::Deserialize;

const RESULT_LIMIT: usize = 20;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CorpusNode {
    id: String,
    kind: String,
    title: String,
    display: Option<String>,
    #[serde(default)]
    display_locales: Vec<(String, String)>,
    summary: Option<String>,
    project_ids: Vec<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CorpusProject {
    slug: String,
    name: String,
    name_en: Option<String>,
    #[serde(default)]
    display_names: Vec<(String, String)>,
    description: String,
    tags: Vec<String>,
    stack: Vec<String>,
    category: Option<String>,
    updated_at: f64,
}

/// `[position, score, field code, text index]`; field and text are null for an empty query.
type Row = (usize, u8, Option<u8>, Option<usize>);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct CorpusQuery {
    query: String,
    kinds: Option<Vec<String>>,
    project_ids: Option<Vec<String>>,
    total: usize,
    by_kind: Vec<(usize, usize)>,
    rows: Vec<Row>,
    project_total: usize,
    project_rows: Vec<Row>,
    haystack: Option<usize>,
    range: Option<(usize, usize)>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SimilarProbe {
    title: String,
    kind: String,
    exclude: Option<String>,
    min_score: Option<f64>,
    found: Option<(usize, f64)>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Corpus {
    nodes: Vec<CorpusNode>,
    projects: Vec<CorpusProject>,
    kinds: Vec<String>,
    texts: Vec<String>,
    queries: Vec<CorpusQuery>,
    /// Hangul inputs the general queries do not reach: emoji before a syllable, decomposed
    /// names, half-width and conjoining jamo.
    added_queries: Vec<CorpusQuery>,
    similar: Vec<SimilarProbe>,
    documents: Vec<CorpusDocument>,
    index_sets: Vec<FilterSet>,
    document_sets: Vec<FilterSet>,
}

#[derive(Deserialize)]
struct CorpusDocument {
    slug: String,
    path: String,
    names: Vec<String>,
}

/// One keystroke of a tree filter and the positions TypeScript kept.
#[derive(Deserialize)]
struct FilterSet {
    query: String,
    matches: Vec<usize>,
}

fn corpus() -> Corpus {
    let text = include_str!("fixtures/parity-corpus.json");
    serde_json::from_str(text).expect("the parity corpus parses")
}

fn field_code(field: MatchField) -> u8 {
    match field {
        MatchField::Name => 0,
        MatchField::Summary => 1,
        MatchField::Id => 2,
    }
}

fn search_nodes(nodes: &[CorpusNode]) -> Vec<SearchNode> {
    nodes
        .iter()
        .map(|node| SearchNode {
            id: node.id.clone(),
            kind: node.kind.clone(),
            title: node.title.clone(),
            display: node.display.clone(),
            display_locales: node
                .display_locales
                .iter()
                .map(|(_, value)| value.clone())
                .collect(),
            summary: node.summary.clone(),
            project_ids: node
                .project_ids
                .iter()
                .map(|id| id.as_str().into())
                .collect(),
        })
        .collect()
}

fn search_projects(projects: &[CorpusProject]) -> Vec<SearchProject> {
    projects
        .iter()
        .map(|project| SearchProject {
            slug: project.slug.clone(),
            name: project.name.clone(),
            name_en: project.name_en.clone(),
            display_names: project
                .display_names
                .iter()
                .map(|(_, value)| value.clone())
                .collect(),
            description: Some(project.description.clone()),
            tags: project.tags.clone(),
            stack: project.stack.clone(),
            category: project.category.clone(),
            updated_at_ms: Some(project.updated_at),
            is_hub: false,
        })
        .collect()
}

/// The texts of a row as the TypeScript wrote it and as this crate answers, for a readable diff.
fn text_of(texts: &[String], index: Option<usize>) -> Option<&str> {
    index.map(|index| texts.get(index).map_or("<missing text>", String::as_str))
}

/// The difference between this crate's answers to one query and TypeScript's, if any.
fn difference(
    corpus: &Corpus,
    index: &OntologyIndex,
    projects: &ProjectIndex,
    case: &CorpusQuery,
) -> Option<String> {
    let filter = SearchFilter {
        kinds: case.kinds.iter().flatten().cloned().collect::<HashSet<_>>(),
        project_ids: case.project_ids.iter().flatten().cloned().collect(),
    };
    let page = index.search(&case.query, RESULT_LIMIT, &filter);
    let rows: Vec<(usize, u8, Option<u8>, Option<&str>)> = page
        .hits
        .iter()
        .map(|hit| {
            (
                hit.node,
                hit.score,
                hit.matched
                    .as_ref()
                    .map(|evidence| field_code(evidence.field)),
                hit.matched.as_ref().map(|evidence| evidence.text.as_str()),
            )
        })
        .collect();
    let expected_rows: Vec<(usize, u8, Option<u8>, Option<&str>)> = case
        .rows
        .iter()
        .map(|&(node, score, field, text)| (node, score, field, text_of(&corpus.texts, text)))
        .collect();
    let expected_by_kind: BTreeMap<String, usize> = case
        .by_kind
        .iter()
        .map(|&(kind, count)| {
            let kind = corpus
                .kinds
                .get(kind)
                .map_or("<missing kind>", String::as_str);
            (kind.to_string(), count)
        })
        .collect();

    let ranked = projects
        .rank_until(&case.query, None, RESULT_LIMIT, || false)
        .expect("nothing stops the ranking");
    let project_rows: Vec<(usize, u8, Option<u8>, Option<&str>)> = ranked
        .hits
        .iter()
        .map(|found| {
            (
                found.project,
                found.score,
                Some(field_code(found.field)),
                Some(found.text.as_str()),
            )
        })
        .collect();
    let expected_project_rows: Vec<(usize, u8, Option<u8>, Option<&str>)> = case
        .project_rows
        .iter()
        .map(|&(project, score, field, text)| (project, score, field, text_of(&corpus.texts, text)))
        .collect();
    // An empty query lists projects by date in the app: an order, not a match.
    let projects_agree = if normalize_for_match(&case.query).is_empty() {
        ranked.total == 0
    } else {
        project_rows == expected_project_rows && ranked.total == case.project_total
    };

    let range_agrees = match case.haystack {
        None => true,
        Some(haystack) => {
            let text = corpus.texts.get(haystack).map_or("", String::as_str);
            find_hangul_match(text, &case.query).map(|range| (range.start, range.end)) == case.range
        }
    };

    let agrees = rows == expected_rows
        && page.total == case.total
        && page.total_by_kind == expected_by_kind
        && projects_agree
        && range_agrees;
    (!agrees).then(|| {
        format!(
            "{:?}: rows {:?} expected {:?}; total {} expected {}; projects agree {projects_agree}; range agrees {range_agrees}",
            case.query, rows, expected_rows, page.total, case.total
        )
    })
}

fn assert_all_agree(section: &str, count: usize, differing: &[String]) {
    println!("{section}: {} of {count} equal", count - differing.len());
    assert!(
        differing.is_empty(),
        "{section}: {} of {count} differ:\n{}",
        differing.len(),
        differing
            .iter()
            .take(20)
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
}

#[test]
fn every_captured_query_ranks_as_the_typescript_matcher_ranked_it() {
    let corpus = corpus();
    let index = OntologyIndex::new(search_nodes(&corpus.nodes));
    let projects = ProjectIndex::new(search_projects(&corpus.projects));
    for (section, cases) in [
        ("queries", &corpus.queries),
        ("added Hangul inputs", &corpus.added_queries),
    ] {
        let differing: Vec<String> = cases
            .iter()
            .filter_map(|case| difference(&corpus, &index, &projects, case))
            .collect();
        assert_all_agree(section, cases.len(), &differing);
    }
}

fn kept(flags: &[bool]) -> Vec<usize> {
    flags
        .iter()
        .enumerate()
        .filter_map(|(position, &kept)| kept.then_some(position))
        .collect()
}

#[test]
fn every_index_filter_keeps_the_concepts_the_typescript_filter_kept() {
    let corpus = corpus();
    let index = OntologyIndex::new(search_nodes(&corpus.nodes));
    let differing: Vec<String> = corpus
        .index_sets
        .iter()
        .filter_map(|set| {
            let found = kept(
                &index
                    .name_or_id_matches_until(&set.query, || false)
                    .unwrap(),
            );
            (found != set.matches)
                .then(|| format!("{:?}: {found:?} expected {:?}", set.query, set.matches))
        })
        .collect();
    assert_all_agree("INDEX sets", corpus.index_sets.len(), &differing);
}

#[test]
fn every_documents_filter_keeps_the_documents_the_typescript_filter_kept() {
    let corpus = corpus();
    let documents: Vec<SearchDocument> = corpus
        .documents
        .iter()
        .map(|document| SearchDocument {
            slug: document.slug.clone(),
            path: document.path.clone(),
            names: document.names.clone(),
            ..SearchDocument::default()
        })
        .collect();
    let documents = DocumentIndex::new(documents);
    let differing: Vec<String> = corpus
        .document_sets
        .iter()
        .filter_map(|set| {
            let found = kept(&documents.matches_until(&set.query, || false).unwrap());
            (found != set.matches)
                .then(|| format!("{:?}: {found:?} expected {:?}", set.query, set.matches))
        })
        .collect();
    assert_all_agree("documents sets", corpus.document_sets.len(), &differing);
}

#[test]
fn every_near_title_probe_finds_what_the_typescript_check_found() {
    let corpus = corpus();
    let candidates: Vec<SimilarNodeCandidate> = corpus
        .nodes
        .iter()
        .enumerate()
        .map(|(position, node)| SimilarNodeCandidate {
            slug: position.to_string(),
            title: node.title.clone(),
            kind: node.kind.clone(),
        })
        .collect();
    let mut differing = Vec::new();
    for probe in &corpus.similar {
        let found = find_similar_node_by_title(
            &probe.title,
            &probe.kind,
            &candidates,
            probe.exclude.as_deref(),
            probe.min_score.unwrap_or(DEFAULT_MIN_SCORE),
        )
        .map(|found| (found.candidate, found.score));
        if found != probe.found {
            differing.push(format!(
                "{:?} ({}): {found:?} expected {:?}",
                probe.title, probe.kind, probe.found
            ));
        }
    }
    assert_all_agree("near-title probes", corpus.similar.len(), &differing);
}
