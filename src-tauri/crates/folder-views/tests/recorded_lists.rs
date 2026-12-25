//! Every list against the recorded answer of the app's TypeScript. The answers are positions in
//! the input, so a difference names its place.

#![expect(
    clippy::indexing_slicing,
    reason = "a helper outside a test fails it by panicking"
)]

mod support;

use std::collections::{HashMap, HashSet};

use folder_views::{
    AgentFinding, Collection, Concept, ConceptGraph, ConceptKind, DocumentTree, FolderDocuments,
    FolderKind, IndexTree, NameOrder, ReaderClock, RelatedReason, RelatedTo, Relation,
    RelationKind, SourceGrouping, SourceGroups, SourceSort, SourceSortColumn, SourceTableRow,
    TreeGroup, TreeOrder, TreeSort, WikiGroup, WikiIndex, WikiPage, WikiReason, WriteUpLink,
    agent_findings, capabilities_under, domain_census, map_census, nearest_domains,
    project_metrics, realm_ledger, related_documents, source_doubts, source_table, tag_index,
};
use serde::Deserialize;
use serde_json::{Value, json};
use support::{
    FOLDERS, HeldDocument, HeldFolder, HeldGraph, HeldSource, LANGUAGES, assert_recorded,
    icu_order, name_order, recorded,
};

#[derive(Deserialize)]
struct Folder {
    input: HeldFolder,
    graph: Value,
    ordered: Value,
    documents: Value,
    trees: Value,
    wiki: Value,
    sources: Value,
}

#[derive(Deserialize)]
struct SmallGraph {
    input: HeldGraph,
    graph: Value,
    ordered: Value,
}

/// `-1` for nothing, as the recorded lists write it.
fn or_none(position: Option<u32>) -> i64 {
    position.map_or(-1, i64::from)
}

fn positions(list: &[Option<u32>]) -> Vec<i64> {
    list.iter().copied().map(or_none).collect()
}

/// Relations inside `project` with an end of a kind the map does not draw.
fn hidden_relations(input: &HeldGraph, project: &str) -> u64 {
    let drawn: HashMap<&str, bool> = input
        .concepts
        .iter()
        .filter(|concept| concept.2.iter().any(|id| id == project))
        .map(|concept| {
            let kinds = ["project", "domain", "capability", "element"];
            (concept.0.as_str(), kinds.contains(&concept.1.as_str()))
        })
        .collect();
    let hidden = |id: &str| drawn.get(id).map(|drawn| !drawn);
    (input.relations.iter())
        .filter_map(|relation| hidden(&relation.0).zip(hidden(&relation.1)))
        .map(|(from, to)| u64::from(from || to))
        .sum()
}

#[expect(
    clippy::too_many_lines,
    reason = "kept whole until the function-size follow-up splits it"
)]
fn assert_graph(what: &str, input: &HeldGraph, graph: &Value, ordered: &Value) {
    let held = input.graph("en");
    let census = map_census(&held);
    let compare = |list: &str, ours: Value| {
        assert_recorded(&format!("{what}, {list}"), &ours, &graph[list]);
    };
    compare("mapCensus", json!([census.concepts, census.relations]));
    compare("containers", json!(positions(&held.containers())));
    compare("nearestDomains", json!(positions(&nearest_domains(&held))));
    compare("degrees", json!(held.degrees()));
    let holders = (0..)
        .zip(&input.concepts)
        .filter(|(_, concept)| ["domain", "project", "capability"].contains(&concept.1.as_str()));
    let under: Vec<_> = holders
        .map(|(at, _)| (at, capabilities_under(&held, at)))
        .filter(|(_, found)| !found.is_empty())
        .collect();
    compare("capabilitiesUnder", json!(under));

    let projects: Vec<_> = graph["projects"]
        .as_array()
        .expect("a list of projects")
        .iter()
        .map(|project| {
            let name = project[0].as_str().expect("a project's name");
            let found = project_metrics(&held, name);
            json!([
                name,
                found.domains,
                found.capabilities,
                found.elements,
                found.documents,
                found.relations
            ])
        })
        .collect();
    // The TypeScript counted a relation to a note the map does not draw; the page now says the map's.
    let mut recorded_projects = graph["projects"].clone();
    for project in recorded_projects
        .as_array_mut()
        .expect("a list of projects")
    {
        let hidden = hidden_relations(input, project[0].as_str().expect("a project's name"));
        project[5] = json!(project[5].as_u64().expect("a count") - hidden);
    }
    assert_recorded(
        &format!("{what}, projects"),
        &json!(projects),
        &recorded_projects,
    );

    // The TypeScript counted a shared domain in one project's row of the index and in every project's
    // metrics. The metrics are the specification's answer (§4), so the rows are held against those.
    let is_project = |at: &Value| {
        let at = at.as_u64().and_then(|at| usize::try_from(at).ok());
        input.concepts[at.expect("a position")]
            .0
            .starts_with("project:")
    };
    let held_by_project = |at: &Value| {
        let at = at.as_u64().and_then(|at| usize::try_from(at).ok());
        let id = &input.concepts[at.expect("a position")].0;
        let of_project = |row: &&Value| row[0].as_str() == id.strip_prefix("project:");
        let recorded = graph["projects"].as_array().expect("a list of projects");
        recorded
            .iter()
            .find(of_project)
            .map_or_else(|| json!([0, 0, 0]), |row| json!([row[3], row[2], row[1]]))
    };

    let index = IndexTree::new(&held, name_order("en"));
    let realms: Vec<_> = graph["realms"]
        .as_array()
        .expect("a list of realms")
        .iter()
        .map(|realm| {
            let at = realm[0].as_u64().and_then(|at| u32::try_from(at).ok());
            let at = at.expect("a realm's position");
            match realm_ledger(&held, &index, at, 12) {
                None => json!([at, null]),
                Some(found) => json!([
                    at,
                    [
                        found.elements,
                        found.capabilities,
                        found.domains,
                        found.descendants,
                        found.depth,
                        found.boundary
                    ],
                    found
                        .crossings
                        .iter()
                        .map(|crossing| [crossing.relation, crossing.outside, crossing.jump])
                        .collect::<Vec<_>>()
                ]),
            }
        })
        .collect();
    let (of_projects, of_domains): (Vec<_>, Vec<_>) =
        realms.into_iter().partition(|realm| is_project(&realm[0]));
    for realm in of_projects.iter().filter(|realm| !realm[1].is_null()) {
        let counts = json!([realm[1][0], realm[1][1], realm[1][2]]);
        assert_recorded(
            &format!("{what}, realm"),
            &counts,
            &held_by_project(&realm[0]),
        );
    }
    let recorded = graph["realms"].as_array().expect("a list of realms");
    let recorded: Vec<_> = recorded
        .iter()
        .filter(|realm| !is_project(&realm[0]))
        .collect();
    assert_recorded(
        &format!("{what}, realms"),
        &json!(of_domains),
        &json!(recorded),
    );

    for language in LANGUAGES {
        let held = input.graph(language);
        let names = name_order(language);
        let rows = IndexTree::new(&held, names).rows();
        let rows: Vec<_> = rows.iter().map(|row| [row.concept, row.depth]).collect();
        let census = domain_census(&held, names, &[ConceptKind::Domain, ConceptKind::Project]);
        let totals: Vec<u32> = census.iter().map(folder_views::CensusRow::total).collect();
        let census: Vec<_> = census
            .iter()
            .map(|row| json!([row.concept, row.capabilities, row.elements]))
            .collect();
        // The TypeScript ordered by capabilities and elements; a row now counts its domains too, so
        // the order is its own and the recorded rows are met by position.
        assert!(
            totals.is_sorted_by(|a, b| a >= b),
            "{what}, the fullest first"
        );
        let what = format!("{what}, in {language}");
        let recorded = &ordered[language];
        assert_recorded(&what, &json!(rows), &recorded["index"]);
        let (of_projects, mut of_domains): (Vec<_>, Vec<_>) =
            census.into_iter().partition(|row| is_project(&row[0]));
        of_domains.sort_by_key(|row| row[0].as_u64());
        for row in &of_projects {
            let held = held_by_project(&row[0]);
            assert_recorded(&what, &json!([row[2], row[1]]), &json!([held[0], held[1]]));
        }
        let recorded = recorded["census"].as_array().expect("a census");
        let mut recorded: Vec<_> = recorded.iter().filter(|row| !is_project(&row[0])).collect();
        recorded.sort_by_key(|row| row[0].as_u64());
        assert_recorded(&what, &json!(of_domains), &json!(recorded));
    }
}

#[test]
fn the_lists_of_concepts_are_the_recorded_ones() {
    for name in FOLDERS {
        let folder: Folder = recorded(name);
        assert_graph(name, &folder.input.graph, &folder.graph, &folder.ordered);
    }
}

#[test]
fn containment_written_wrong_in_every_way_gives_the_recorded_lists() {
    let graphs: Vec<SmallGraph> = recorded("small-graphs");
    for (at, small) in graphs.iter().enumerate() {
        let what = format!("small graph {at}");
        assert_graph(&what, &small.input, &small.graph, &small.ordered);
    }
}

const fn reason_text(reason: RelatedReason) -> &'static str {
    match reason {
        RelatedReason::Frontmatter => "frontmatter.projects",
        RelatedReason::Link => "wikilink",
        RelatedReason::Address => "project-url",
        RelatedReason::Title => "title",
        RelatedReason::Summary => "summary",
        RelatedReason::Tag => "tag",
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Asked {
    project_slug: String,
    project_name: Option<String>,
    #[serde(default)]
    aliases: Vec<String>,
}

#[test]
fn the_lists_of_notes_are_the_recorded_ones() {
    let names = name_order("ko");
    for name in FOLDERS {
        let Folder {
            input, documents, ..
        } = recorded(name);
        let frontmatters = input.frontmatters();
        let rows = || {
            let notes = input.documents.iter().zip(&frontmatters);
            notes.map(|(note, frontmatter)| note.row(frontmatter))
        };
        let held = FolderDocuments::new(rows());
        let compare = |list: &str, ours: Value| {
            assert_recorded(&format!("{name}, {list}"), &ours, &documents[list]);
        };
        let bits = |at: usize| {
            let position = u32::try_from(at).expect("a position");
            let is_profile =
                frontmatters[at].text("architecture_schema") == Some("architecture-profile/v1");
            u8::from(held.collection(position) == Some(Collection::Ontology))
                + 2 * u8::from(held.is_authorable(position))
                + 4 * u8::from(is_profile)
        };
        let collections: Vec<_> = (0..input.documents.len()).map(bits).collect();
        compare("collections", json!(collections));
        compare("firstReadable", json!(or_none(held.first_readable(None))));
        let initial = [Collection::Guides, Collection::Ontology].map(|preferred| {
            match held.initial_collection(preferred) {
                None => "all",
                Some(Collection::Guides) => "guides",
                Some(Collection::Ontology) => "ontology",
            }
        });
        compare("initial", json!(initial));
        let tags = [None, Some(Collection::Guides), Some(Collection::Ontology)].map(|collection| {
            tag_index(held.listed(collection).map(|at| {
                let note: &HeldDocument = &input.documents[at as usize];
                (at, note.4.as_slice())
            }))
        });
        compare("tags", json!(tags));
        let contents = held.contents();
        let kind = contents.kind.map(|kind| match kind {
            FolderKind::Code => "code",
            FolderKind::Fde => "fde",
        });
        let shape = contents.shape;
        compare(
            "contents",
            json!([
                contents.documents,
                contents.concepts,
                kind,
                shape.map,
                shape.wiki,
                shape.organization,
                shape.organization_documents
            ]),
        );

        let at: HashMap<&str, usize> = (input.documents.iter().enumerate())
            .map(|(at, note)| (note.0.as_str(), at))
            .collect();
        let asked: Vec<(Asked, Value)> =
            serde_json::from_value(documents["related"].clone()).expect("questions and answers");
        for (asked, answer) in asked {
            let mut related_names = vec![asked.project_slug];
            related_names.extend(asked.aliases);
            let asked = RelatedTo {
                names: related_names,
                title: asked.project_name,
            };
            let related = related_documents(&asked, names, rows());
            let found: Vec<_> = related
                .iter()
                .take(50)
                .map(|note| {
                    let reasons: Vec<_> = note.reasons.iter().copied().map(reason_text).collect();
                    json!([at[&*note.slug], note.score, reasons])
                })
                .collect();
            assert_recorded(&format!("{name}, about {asked:?}"), &json!(found), &answer);
        }
    }
}

#[test]
fn the_tree_is_in_every_recorded_order() {
    for name in FOLDERS {
        let Folder { input, trees, .. } = recorded(name);
        let frontmatters = input.frontmatters();
        for language in LANGUAGES {
            let names = name_order(language);
            let orders = [TreeSort::Name, TreeSort::Recent].map(|sort| {
                [TreeGroup::FoldersFirst, TreeGroup::NotesFirst].map(|group| {
                    let order = TreeOrder { group, sort };
                    let tree = DocumentTree::new(order, names, input.tree(&frontmatters, language));
                    let folders = input.folders.iter();
                    folders
                        .map(|folder| tree.shown(&folder.0).to_vec())
                        .collect::<Vec<_>>()
                })
            });
            let ours = json!(orders.as_flattened());
            assert_recorded(&format!("{name}, in {language}"), &ours, &trees[language]);
        }
    }
}

fn wiki_reason_text(reason: WikiReason) -> &'static str {
    match reason {
        WikiReason::Disagreement => "disagreement",
        WikiReason::Superseded => "superseded",
        WikiReason::Stale => "stale",
        WikiReason::Unhashed => "unhashed",
        WikiReason::Rule(code) => code,
    }
}

#[test]
fn the_wiki_index_is_the_recorded_one() {
    for name in FOLDERS {
        let Folder { input, wiki, .. } = recorded(name);
        // The recording also marks a page for a missing link, which is advice now and marks none.
        let recorded_reasons: Vec<(Option<i64>, Vec<String>)> =
            serde_json::from_value(wiki["reasons"].clone()).expect("the reasons of each page");
        let recorded_reasons: Vec<_> = recorded_reasons
            .into_iter()
            .map(|(written_at_ms, mut reasons)| {
                reasons.retain(|reason| reason != "missingLink");
                (written_at_ms, reasons)
            })
            .collect();
        let agent = agent_findings(input.wiki_findings.iter().filter_map(|(code, pages)| {
            let finding = match code.as_str() {
                "disagreement" => AgentFinding::Disagreement,
                "superseded" => AgentFinding::Superseded,
                _ => return None,
            };
            Some((finding, pages.as_slice()))
        }));
        let doubts = source_doubts(input.wiki_links.iter().map(
            |(slug, is_behind, is_unhashed)| WriteUpLink {
                slug,
                is_behind: *is_behind,
                is_unhashed: *is_unhashed,
            },
        ));
        let pages = || {
            input.wiki.iter().map(|page| WikiPage {
                slug: &page.0,
                title: &page.1,
                compiled_at: page.2.as_deref(),
                checks: &page.4,
                agent: agent.get(&page.0).copied().unwrap_or_default(),
                doubt: doubts.get(page.0.as_str()).copied(),
            })
        };
        let clock = ReaderClock {
            now_ms: input.now,
            offset_minutes: &|_| 540,
        };
        let at: HashMap<&str, usize> = (input.wiki.iter().enumerate())
            .map(|(at, page)| (page.0.as_str(), at))
            .collect();
        for language in LANGUAGES {
            let names = name_order(language);
            let index = WikiIndex::new(names, clock, pages());
            // The recording lists a page under what it is as well as under attention; the column
            // lists it once, so each recorded group is read as the order of its own pages.
            let whole = |group| -> Vec<usize> {
                let entries = index.group(group).iter();
                entries.map(|entry| at[&*entry.slug]).collect()
            };
            let attention = whole(WikiGroup::Attention);
            let documents = whole(WikiGroup::Documents);
            let needs_look: HashSet<usize> = attention.iter().copied().collect();
            let mut placed = 0;
            for group in wiki["groups"][language].as_array().expect("groups") {
                let mut pages: Vec<usize> =
                    serde_json::from_value(group[3].clone()).expect("places of pages");
                if group[0] == "attention" {
                    pages.retain(|&page| !recorded_reasons[page].1.is_empty());
                    assert_eq!(attention, pages, "{name}, attention in {language}");
                    continue;
                }
                let of_group: HashSet<usize> = pages.iter().copied().collect();
                let expected = pages.into_iter().filter(|page| !needs_look.contains(page));
                let expected: Vec<usize> = expected.collect();
                let listed = documents.iter().filter(|page| of_group.contains(page));
                let listed: Vec<usize> = listed.copied().collect();
                assert_eq!(listed, expected, "{name}, {} in {language}", group[0]);
                placed += listed.len();
            }
            assert_eq!(
                (placed, placed + attention.len()),
                (documents.len(), input.wiki.len()),
                "{name}, every page once in {language}"
            );
            let reasons = input.wiki.iter().map(|page| {
                let entry = index.entry(&page.0).expect("every page is placed");
                let reasons = entry.reasons.iter().copied().map(wiki_reason_text);
                json!([entry.written_at_ms, reasons.collect::<Vec<_>>()])
            });
            let reasons: Vec<_> = reasons.collect();
            assert_recorded(
                &format!("{name}, reasons"),
                &json!(reasons),
                &json!(recorded_reasons),
            );
        }
    }
}

fn table_row(row: &SourceTableRow<'_>) -> Value {
    let end = |group: Option<&&folder_views::SourceGroup>| {
        let named = group.filter(|_| row.is_alike());
        named.map_or_else(String::new, |group| group.key.text())
    };
    let members = if row.is_alike() { row.groups.len() } else { 0 };
    json!([
        row.key_text(),
        row.total,
        row.waiting,
        members,
        end(row.groups.first()),
        end(row.groups.last())
    ])
}

#[test]
fn the_sources_table_is_the_recorded_one_in_every_order() {
    const COLUMNS: [SourceSortColumn; 5] = [
        SourceSortColumn::Name,
        SourceSortColumn::Sources,
        SourceSortColumn::WithPage,
        SourceSortColumn::Waiting,
        SourceSortColumn::Latest,
    ];
    for name in FOLDERS {
        let Folder { input, sources, .. } = recorded(name);
        let held = SourceGroups::new(input.sources.iter().map(HeldSource::row));
        let today = sources["today"]
            .as_u64()
            .and_then(|day| u32::try_from(day).ok());
        let today = today.expect("a day");
        let writing: HashSet<String> =
            serde_json::from_value(sources["writing"].clone()).expect("keys of folders");
        let shape = held.shape();
        let grouping = |has_read_all| match shape.grouping(has_read_all) {
            SourceGrouping::Folder => "folder",
            SourceGrouping::Type => "type",
        };
        let compare = |list: &str, ours: Value| {
            assert_recorded(&format!("{name}, {list}"), &ours, &sources[list]);
        };
        let counts = [shape.folders, shape.first_level, shape.types];
        compare(
            "shape",
            json!([
                counts[0],
                counts[1],
                counts[2],
                grouping(true),
                grouping(false)
            ]),
        );
        let both = [SourceGrouping::Folder, SourceGrouping::Type];
        let groups = both.map(|grouping| {
            let mut groups: Vec<_> = held
                .groups(grouping)
                .map(|group| {
                    let latest = or_none(group.latest_day(today));
                    let key = group.key.text();
                    let name = group.key.name();
                    (
                        key,
                        name,
                        group.total,
                        group.by_state,
                        group.waiting,
                        latest,
                    )
                })
                .collect();
            groups.sort_by(|left, right| answer_format::utf16::compare(&left.0, &right.0));
            groups
        });
        compare("groups", json!(groups));
        let tables = both.map(|grouping| {
            let mut tables = Vec::new();
            for column in COLUMNS {
                for is_descending in [false, true] {
                    let sort = SourceSort {
                        column,
                        is_descending,
                    };
                    let is_being_written =
                        |group: &folder_views::SourceGroup| writing.contains(&group.key.text());
                    let rows = source_table(&held, grouping, is_being_written, sort, today);
                    tables.push(rows.iter().map(table_row).collect::<Vec<_>>());
                }
            }
            tables
        });
        compare("tables", json!(tables));
    }
}

#[derive(Deserialize)]
struct Titles {
    names: Vec<String>,
    orders: HashMap<String, Vec<(usize, u32)>>,
}

/// The neighbours of the recorded order that `names` puts the other way, or tells apart where
/// JavaScript does not, or the reverse.
fn pairs_ordered_otherwise(titles: &Titles, language: &str, names: NameOrder) -> Vec<String> {
    let order = &titles.orders[language];
    let pairs = order.iter().zip(order.iter().skip(1));
    pairs
        .filter_map(|(&(left, left_rank), &(right, right_rank))| {
            let (left, right) = (titles.names.get(left)?, titles.names.get(right)?);
            let ours = names.compare(left, right);
            let by_key = names.sort_key(left).cmp(&names.sort_key(right));
            let theirs = left_rank.cmp(&right_rank);
            (ours != theirs || by_key != theirs).then(|| format!("{left} < {right}"))
        })
        .collect()
}

#[test]
fn every_title_is_in_the_order_javascript_gives_it() {
    let titles: HashMap<String, Titles> = recorded("titles");
    for (set, titles) in &titles {
        for language in LANGUAGES {
            let pairs = pairs_ordered_otherwise(titles, language, name_order(language));
            assert!(pairs.is_empty(), "{set}, {language}: {}", pairs.join("\n"));
        }
    }
}

/// The pairs to look at again when the app's tables are made with the radical order: then both
/// lists are empty and `support::by_radical` goes.
#[test]
fn icu_orders_only_a_character_outside_the_main_han_block_otherwise() {
    let titles: HashMap<String, Titles> = recorded("titles");
    let mut pairs = Vec::new();
    for set in ["real", "made"] {
        for language in LANGUAGES {
            let found = pairs_ordered_otherwise(&titles[set], language, icu_order(language));
            pairs.extend(found.into_iter().map(|pair| format!("{language}: {pair}")));
        }
    }
    let expected = [
        "ko: 𠮷野家-72 < 検索",
        "en: 𠮷野家-72 < 搜索 37",
        "ja: 𠮷野家-72 < 订单 10",
        "ko: 𠮷野家-993 < 検索 0",
        "en: 𠮷野家-993 < 搜索",
        "ja: 𠮷野家-993 < 订单",
    ];
    assert_eq!(pairs, expected);
}

/// The edges no recorded folder has: a folder of an organization, and none at all.
#[test]
fn a_folder_is_an_organizations_only_while_it_states_no_concept() {
    let note = |slug: &str, frontmatter: &str| {
        let text = format!("---\n{frontmatter}\n---");
        let path = format!("{slug}.md");
        HeldDocument(
            slug.into(),
            path,
            slug.into(),
            String::new(),
            vec![],
            vec![],
            0,
            text,
        )
    };
    let contents = |notes: &[HeldDocument]| {
        let read: Vec<_> = notes.iter().map(HeldDocument::frontmatter).collect();
        let rows = notes.iter().zip(&read);
        FolderDocuments::new(rows.map(|(note, frontmatter)| note.row(frontmatter))).contents()
    };
    assert_eq!(contents(&[]).kind, None);
    let mut notes = vec![
        note("organization/_template", "type: unit"),
        note("organization/rules/refunds", "type: unit"),
        note("deliverables/plan", "kind: capability"),
    ];
    let found = contents(&notes);
    assert_eq!(found.kind, Some(FolderKind::Fde));
    assert!(!found.shape.organization_documents && !found.shape.map);
    assert_eq!(found.concepts, 1);
    notes.push(note("organization/sales", "type: unit"));
    assert!(contents(&notes).shape.organization_documents);
    notes.push(note("domains/orders", "kind: domain"));
    assert_eq!(contents(&notes).kind, Some(FolderKind::Code));
}

/// A graph without concepts answers every question.
#[test]
fn an_empty_graph_has_empty_lists() {
    let graph = ConceptGraph::default();
    let index = IndexTree::new(&graph, name_order("ko"));
    assert!(graph.is_empty() && index.rows().is_empty());
    assert_eq!(realm_ledger(&graph, &index, 0, 6), None);
    assert!(capabilities_under(&graph, 0).is_empty());
}

/// Two siblings with one name stand in the order of the relations that place them.
#[test]
fn siblings_of_one_name_keep_the_order_of_their_relations() {
    let concept = |id, kind| Concept::<&str> {
        id,
        kind,
        name: "Orders",
        projects: &[],
    };
    let contains = |to| Relation {
        from: "all",
        to,
        kind: RelationKind::Contains,
    };
    let rows = |relations: [Relation<'_>; 2]| -> Vec<u32> {
        let concepts = [
            concept("all", ConceptKind::Domain),
            concept("first", ConceptKind::Capability),
            concept("second", ConceptKind::Capability),
        ];
        let graph = ConceptGraph::new(concepts, relations);
        let index = IndexTree::new(&graph, name_order("ko"));
        index.rows().iter().map(|row| row.concept).collect()
    };
    assert_eq!(rows([contains("first"), contains("second")]), [0, 1, 2]);
    assert_eq!(rows([contains("second"), contains("first")]), [0, 2, 1]);
}

/// A relation to an id no concept has keeps its place in the folder's list, touches its other end
/// and leaves no realm.
#[test]
fn a_relation_to_nothing_only_touches_its_other_end() {
    let concept = |id| Concept::<&str> {
        id,
        kind: ConceptKind::Domain,
        name: id,
        projects: &[],
    };
    let depends = |from, to| Relation {
        from,
        to,
        kind: RelationKind::DependsOn,
    };
    let graph = ConceptGraph::new(
        [concept("a"), concept("b")],
        [depends("a", "gone"), depends("a", "b")],
    );
    assert_eq!(graph.degrees(), [2, 1]);
    let index = IndexTree::new(&graph, name_order("ko"));
    let ledger = realm_ledger(&graph, &index, 0, 6).expect("a realm");
    let crossings: Vec<u32> = ledger.crossings.iter().map(|to| to.relation).collect();
    assert_eq!((ledger.boundary, crossings), (1, vec![1]));
}
