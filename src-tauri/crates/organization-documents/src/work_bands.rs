//! Which work each document of the folder belongs to: what the Organization list is ordered by.
//!
//! A work goes to the work it is `part_of`, all the way up. A role and a unit go to none: a person
//! does many jobs. Any other document goes to the work it is linked with by one link, and a
//! decision or a commitment with no such link to the work of what it is about. No text is
//! compared, and `done_by`, `owned_by`, `pulls_against` and `then` never join a document to a
//! work: through a person everything is linked to everything.
//!
//! It reads the overview's standing answers only. Linear in the documents and their links, with
//! one sort of the bands and of each band's documents.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use serde::Serialize;

use crate::overview::{Overview, OverviewAnswer, OverviewDocument};
use crate::process_flow::{Way, walk};
use crate::shape::{CHANGES, DocumentType, PART_OF, THEN};

const ABOUT: &str = "about";
const NEEDS: &str = "needs";
const USES: &str = "uses";

/// A document that belongs to a work.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HeldDocument {
    pub slug: String,
    /// The other works it is linked with as well, by slug: it is shown under one work only.
    pub also_in: Vec<String>,
}

/// A job a person taught the AI for a work.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BandJob {
    /// The path of its file.
    pub path: String,
    pub title: String,
}

/// A work that is part of no other, and what belongs to it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WorkBand {
    pub work: String,
    /// The work itself, its steps in their order, then its decisions, systems, commitments and
    /// goals, each by slug.
    pub holds: Vec<HeldDocument>,
    /// The jobs whose files say they are this work ([`crate::tell_taught_jobs`]).
    pub jobs: Vec<BandJob>,
}

/// The folder by its work.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub(crate) struct ByWork {
    pub(crate) bands: Vec<WorkBand>,
    /// The documents that belong to no work and have a finding.
    pub(crate) unattached: Vec<String>,
}

/// What a person has to look at in a document or a band, counted by kind.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
struct Findings {
    differ: usize,
    past_due: usize,
    paper: usize,
    secondhand: usize,
    /// Open questions and relations nobody answered.
    to_ask: usize,
}

impl Findings {
    fn add(&mut self, other: Self) {
        self.differ += other.differ;
        self.past_due += other.past_due;
        self.paper += other.paper;
        self.secondhand += other.secondhand;
        self.to_ask += other.to_ask;
    }

    /// The most pressing kind first, then the more of each: smaller comes first.
    fn place(self) -> impl Ord {
        let kind = if self.differ > 0 {
            0
        } else if self.past_due > 0 {
            1
        } else if self.paper > 0 {
            2
        } else if self.secondhand > 0 {
            3
        } else if self.to_ask > 0 {
            4
        } else {
            5
        };
        (
            kind,
            std::cmp::Reverse((self.differ, self.past_due, self.to_ask)),
        )
    }
}

/// How often a document is linked with each top work, by the work's place among the documents.
type Links = BTreeMap<usize, usize>;

struct Folder<'a> {
    documents: &'a [OverviewDocument],
    at: HashMap<&'a str, usize>,
    /// Each work's top work; `None` for a document that is no work.
    top: Vec<Option<usize>>,
    /// Each document's links with works, one link away.
    one_link: Vec<Links>,
}

impl<'a> Folder<'a> {
    fn read(documents: &'a [OverviewDocument]) -> Self {
        let mut folder = Self {
            documents,
            at: documents
                .iter()
                .enumerate()
                .map(|(at, document)| (document.slug.as_str(), at))
                .collect(),
            top: vec![None; documents.len()],
            one_link: vec![Links::new(); documents.len()],
        };
        folder.top = folder.top_works();
        folder.one_link = folder.one_links();
        folder
    }

    fn kind(&self, at: usize) -> Option<DocumentType> {
        self.documents.get(at).map(|document| document.kind)
    }

    fn slug(&self, at: usize) -> &'a str {
        self.documents
            .get(at)
            .map_or("", |document| document.slug.as_str())
    }

    /// The documents of the folder a relation's standing answers name, in the overview's order.
    fn linked<'s>(&'s self, document: &'a OverviewDocument, says: &str) -> Vec<usize>
    where
        'a: 's,
    {
        standing(document, says)
            .filter_map(|answer| self.at.get(answer.to.as_deref()?).copied())
            .collect()
    }

    /// Each work's top work: `part_of` followed upward, the first by slug when there are several,
    /// until a work repeats. Every work is walked once.
    fn top_works(&self) -> Vec<Option<usize>> {
        let above: Vec<Option<usize>> = self
            .documents
            .iter()
            .map(|document| {
                if document.kind != DocumentType::Work {
                    return None;
                }
                self.linked(document, PART_OF)
                    .into_iter()
                    .filter(|to| self.kind(*to) == Some(DocumentType::Work))
                    .min_by_key(|to| self.slug(*to))
            })
            .collect();
        let mut top: Vec<Option<usize>> = vec![None; self.documents.len()];
        let mut place: Vec<Option<usize>> = vec![None; self.documents.len()];
        for (start, document) in self.documents.iter().enumerate() {
            if document.kind != DocumentType::Work {
                continue;
            }
            let mut path = Vec::new();
            let mut work = start;
            let mut circle = None;
            let end = loop {
                if let Some(known) = top.get(work).copied().flatten() {
                    break known;
                }
                if let Some(first) = place.get(work).copied().flatten() {
                    circle = Some(first);
                    break work;
                }
                if let Some(slot) = place.get_mut(work) {
                    *slot = Some(path.len());
                }
                path.push(work);
                match above.get(work).copied().flatten() {
                    Some(next) => work = next,
                    None => break work,
                }
            };
            for (step, on_the_way) in path.into_iter().enumerate() {
                if let Some(slot) = top.get_mut(on_the_way) {
                    // A work in a circle ends where it began: it is its own top work.
                    let in_circle = circle.is_some_and(|first| step >= first);
                    *slot = Some(if in_circle { on_the_way } else { end });
                }
            }
        }
        top
    }

    fn one_links(&self) -> Vec<Links> {
        let mut links = vec![Links::new(); self.documents.len()];
        let mut count = |of: usize, top: usize| {
            if let Some(slot) = links.get_mut(of) {
                *slot.entry(top).or_default() += 1;
            }
        };
        for (at, document) in self.documents.iter().enumerate() {
            let mine: &[&str] = match document.kind {
                DocumentType::Decision | DocumentType::Commitment => &[ABOUT],
                DocumentType::Goal => &[CHANGES],
                DocumentType::Work => &[NEEDS, USES],
                DocumentType::Unit | DocumentType::Role | DocumentType::System => &[],
            };
            let own_top = self.top.get(at).copied().flatten();
            for says in mine {
                for to in self.linked(document, says) {
                    if let Some(top) = own_top {
                        count(to, top);
                    } else if let Some(top) = self.top.get(to).copied().flatten() {
                        count(at, top);
                    }
                }
            }
        }
        links
    }

    /// The top works a document is linked with, each with its links; empty for one that belongs to
    /// no work.
    fn works_of(&self, at: usize) -> Links {
        let Some(document) = self.documents.get(at) else {
            return Links::new();
        };
        if let Some(top) = self.top.get(at).copied().flatten() {
            return Links::from([(top, 1)]);
        }
        if matches!(document.kind, DocumentType::Role | DocumentType::Unit) {
            return Links::new();
        }
        let near = self.one_link.get(at).cloned().unwrap_or_default();
        let may_look_further = matches!(
            document.kind,
            DocumentType::Decision | DocumentType::Commitment
        );
        if !near.is_empty() || !may_look_further {
            return near;
        }
        let mut links = Links::new();
        let about: BTreeSet<usize> = self.linked(document, ABOUT).into_iter().collect();
        for to in about {
            for top in self.one_link.get(to).into_iter().flat_map(Links::keys) {
                *links.entry(*top).or_default() += 1;
            }
        }
        links
    }

    /// `steps`, given by slug, in the order the flow walks them; one no `then` touches comes after
    /// the ordered ones.
    fn in_step_order(&self, steps: Vec<usize>) -> Vec<usize> {
        let node_of: HashMap<usize, usize> = steps
            .iter()
            .enumerate()
            .map(|(node, at)| (*at, node))
            .collect();
        let mut ways = Vec::new();
        let mut touched = vec![false; steps.len()];
        for (from, at) in steps.iter().enumerate() {
            let Some(document) = self.documents.get(*at) else {
                continue;
            };
            for (first, answer) in standing(document, THEN).enumerate() {
                let to = answer
                    .to
                    .as_deref()
                    .and_then(|slug| self.at.get(slug))
                    .and_then(|to| node_of.get(to));
                let Some(&to) = to else { continue };
                ways.push(Way {
                    from,
                    to,
                    written: answer
                        .claims
                        .iter()
                        .any(|claim| claim.basis == crate::shape::Basis::Written),
                    // The overview carries no condition; it only picks where a ring begins.
                    conditional: false,
                    first,
                });
                for end in [from, to] {
                    if let Some(seen) = touched.get_mut(end) {
                        *seen = true;
                    }
                }
            }
        }
        if ways.is_empty() {
            return steps;
        }
        let (ordered, rest): (Vec<usize>, Vec<usize>) = walk(steps.len(), &ways)
            .order
            .into_iter()
            .partition(|node| touched.get(*node) == Some(&true));
        ordered
            .into_iter()
            .chain(rest)
            .filter_map(|node| steps.get(node).copied())
            .collect()
    }
}

fn standing<'a>(
    document: &'a OverviewDocument,
    says: &str,
) -> impl Iterator<Item = &'a OverviewAnswer> + use<'a> {
    document
        .relations
        .iter()
        .find(|relation| relation.says == says)
        .into_iter()
        .flat_map(|relation| relation.answers.iter().filter(|answer| answer.standing))
}

/// Every document's findings, by slug.
fn findings(overview: &Overview) -> HashMap<&str, Findings> {
    let mut found: HashMap<&str, Findings> = HashMap::new();
    for row in &overview.accounts_differ {
        found.entry(&row.slug).or_default().differ += 1;
    }
    for row in &overview.past_due {
        found.entry(&row.slug).or_default().past_due += 1;
    }
    for row in &overview.paper_out_of_date {
        found.entry(&row.slug).or_default().paper += 1;
    }
    for row in &overview.secondhand {
        found.entry(&row.slug).or_default().secondhand += 1;
    }
    for row in &overview.not_known {
        found.entry(&row.slug).or_default().to_ask += 1;
    }
    for document in &overview.documents {
        if !document.open_questions.is_empty() {
            found.entry(&document.slug).or_default().to_ask += document.open_questions.len();
        }
    }
    found
}

/// Where a type stands in a band, after the work itself.
fn place_of_kind(kind: DocumentType) -> usize {
    match kind {
        DocumentType::Work => 0,
        DocumentType::Decision => 1,
        DocumentType::System => 2,
        DocumentType::Commitment => 3,
        DocumentType::Goal => 4,
        DocumentType::Role | DocumentType::Unit => 5,
    }
}

/// The documents and findings of `overview` by the work they belong to. Its documents are in slug
/// order; its own `work_bands` and `unattached` are not read.
pub(crate) fn by_work(overview: &Overview) -> ByWork {
    let folder = Folder::read(&overview.documents);
    let found = findings(overview);
    let found_in = |at: usize| found.get(folder.slug(at)).copied().unwrap_or_default();
    let mut held: BTreeMap<usize, Vec<(usize, Vec<String>)>> = BTreeMap::new();
    let mut total: HashMap<usize, Findings> = HashMap::new();
    let mut unattached = Vec::new();
    for at in 0..overview.documents.len() {
        let works = folder.works_of(at);
        // The most links, then the smallest slug; findings are never asked, so settling one
        // moves nothing.
        let Some(home) = works
            .iter()
            .min_by_key(|(work, links)| (std::cmp::Reverse(**links), folder.slug(**work)))
            .map(|(work, _)| *work)
        else {
            let findings = found_in(at);
            if findings != Findings::default() {
                unattached.push((findings, at));
            }
            continue;
        };
        let mut also_in: Vec<String> = works
            .keys()
            .filter(|work| **work != home)
            .map(|work| folder.slug(*work).to_string())
            .collect();
        also_in.sort_unstable();
        held.entry(home).or_default().push((at, also_in));
        total.entry(home).or_default().add(found_in(at));
    }
    let mut bands: Vec<(Findings, WorkBand)> = held
        .into_iter()
        .map(|(work, documents)| {
            let findings = total.get(&work).copied().unwrap_or_default();
            (findings, band(&folder, work, documents))
        })
        .collect();
    bands.sort_by(|(a, one), (b, other)| {
        (a.place())
            .cmp(&b.place())
            .then_with(|| in_counting_order(&one.work, &other.work))
    });
    unattached.sort_by(|(a, one), (b, other)| {
        (a.place())
            .cmp(&b.place())
            .then_with(|| in_counting_order(folder.slug(*one), folder.slug(*other)))
    });
    ByWork {
        bands: bands.into_iter().map(|(_, band)| band).collect(),
        unattached: unattached
            .into_iter()
            .map(|(_, at)| folder.slug(at).to_string())
            .collect(),
    }
}

/// Two names as a person files them: a run of digits by its number, so 11 comes before 100.
fn in_counting_order(one: &str, other: &str) -> std::cmp::Ordering {
    let digits =
        |text: &str| text.len() - text.trim_start_matches(|c: char| c.is_ascii_digit()).len();
    let (mut left, mut right) = (one, other);
    while let (Some(a), Some(b)) = (left.chars().next(), right.chars().next()) {
        let (number, its) = (digits(left), digits(right));
        let (taken, its, order) = if number > 0 && its > 0 {
            let (a, b) = (
                left[..number].trim_start_matches('0'),
                right[..its].trim_start_matches('0'),
            );
            (number, its, a.len().cmp(&b.len()).then_with(|| a.cmp(b)))
        } else {
            (a.len_utf8(), b.len_utf8(), a.cmp(&b))
        };
        if order.is_ne() {
            return order;
        }
        (left, right) = (&left[taken..], &right[its..]);
    }
    left.len().cmp(&right.len()).then_with(|| one.cmp(other))
}

/// One band of `work`, whose `documents` are in slug order.
fn band(folder: &Folder<'_>, work: usize, documents: Vec<(usize, Vec<String>)>) -> WorkBand {
    let mut also_in: HashMap<usize, Vec<String>> = HashMap::new();
    let mut steps = Vec::new();
    let mut rest = Vec::new();
    for (at, others) in documents {
        also_in.insert(at, others);
        if at == work {
            continue;
        }
        if folder.kind(at) == Some(DocumentType::Work) {
            steps.push(at);
        } else {
            rest.push(at);
        }
    }
    rest.sort_by_key(|at| folder.kind(*at).map(place_of_kind));
    let holds = std::iter::once(work)
        .chain(folder.in_step_order(steps))
        .chain(rest)
        .map(|at| HeldDocument {
            slug: folder.slug(at).to_string(),
            also_in: also_in.remove(&at).unwrap_or_default(),
        })
        .collect();
    WorkBand {
        work: folder.slug(work).to_string(),
        holds,
        jobs: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    use crate::organization_document::OpenQuestion;
    use crate::overview::OverviewRelation;
    use crate::signals::{AccountsDiffer, NotKnown, PastDue};

    #[test]
    fn numbered_works_stand_in_counting_order() {
        let mut names = [
            "work/100",
            "work/11",
            "work/10",
            "work/2",
            "work/02-b",
            "입고-9",
            "입고-10",
        ];
        names.sort_by(|a, b| in_counting_order(a, b));
        assert_eq!(
            names,
            [
                "work/2",
                "work/02-b",
                "work/10",
                "work/11",
                "work/100",
                "입고-9",
                "입고-10"
            ]
        );
    }

    fn kind_of(slug: &str) -> DocumentType {
        crate::shape::type_of_document_slug(&full(slug)).unwrap()
    }

    fn full(slug: &str) -> String {
        format!("organization/{slug}")
    }

    /// A document with its standing links, `(says, targets)`.
    fn document(slug: &str, links: &[(&str, &[&str])]) -> OverviewDocument {
        OverviewDocument {
            slug: full(slug),
            kind: kind_of(slug),
            title: slug.to_string(),
            summary: String::new(),
            relations: links
                .iter()
                .map(|(says, targets)| OverviewRelation {
                    says: (*says).to_string(),
                    one: false,
                    answers: targets.iter().map(|to| answer(to, true)).collect(),
                })
                .collect(),
            open_questions: Vec::new(),
            has_reading: false,
        }
    }

    fn answer(to: &str, standing: bool) -> OverviewAnswer {
        OverviewAnswer {
            answer: to.to_string(),
            to: Some(full(to)),
            standing,
            retired: None,
            claims: Vec::new(),
            claim_ids: Vec::new(),
            ruling: None,
        }
    }

    fn folder(mut documents: Vec<OverviewDocument>) -> Overview {
        documents.sort_by(|a, b| a.slug.cmp(&b.slug));
        Overview {
            documents,
            accounts_differ: Vec::new(),
            paper_out_of_date: Vec::new(),
            secondhand: Vec::new(),
            not_known: Vec::new(),
            past_due: Vec::new(),
            work_bands: Vec::new(),
            unattached: Vec::new(),
            sources_unread: Vec::new(),
            problems: Vec::new(),
            documents_read: 0,
            documents_unreadable: 0,
        }
    }

    fn differ(slug: &str, says: &str) -> AccountsDiffer {
        AccountsDiffer {
            slug: full(slug),
            says: says.to_string(),
            between: Vec::new(),
        }
    }

    fn missing(slug: &str) -> NotKnown {
        NotKnown {
            slug: full(slug),
            missing: "x".to_string(),
            last_answer_ended: Vec::new(),
        }
    }

    fn late(slug: &str) -> PastDue {
        PastDue {
            slug: full(slug),
            due: "2026-11-01".to_string(),
            state: None,
        }
    }

    fn short(slug: &str) -> String {
        slug.trim_start_matches("organization/").to_string()
    }

    /// Each band as `work: what it holds`, and `+` before the other works of a document.
    fn drawn(overview: &Overview) -> Vec<String> {
        by_work(overview)
            .bands
            .iter()
            .map(|band| {
                let holds: Vec<String> = band
                    .holds
                    .iter()
                    .map(|held| {
                        let mut words = short(&held.slug);
                        for other in &held.also_in {
                            words.push('+');
                            words.push_str(&short(other));
                        }
                        words
                    })
                    .collect();
                format!("{}: {}", short(&band.work), holds.join(" "))
            })
            .collect()
    }

    fn works(overview: &Overview) -> Vec<String> {
        by_work(overview)
            .bands
            .iter()
            .map(|band| short(&band.work))
            .collect()
    }

    #[test]
    fn a_step_folds_under_the_work_at_the_top_and_takes_the_first_by_slug() {
        let steps = folder(vec![
            document("work/claims", &[]),
            document("work/check", &[("part_of", &["work/claims"])]),
            document("work/photos", &[("part_of", &["work/check"])]),
            document("work/both", &[("part_of", &["work/orders", "work/claims"])]),
            document("work/orders", &[]),
        ]);
        assert_eq!(
            drawn(&steps),
            [
                "work/claims: work/claims work/both work/check work/photos",
                "work/orders: work/orders"
            ]
        );
    }

    #[test]
    fn a_circle_of_part_of_ends_and_a_work_outside_it_goes_to_where_it_enters() {
        let circle = folder(vec![
            document("work/a", &[("part_of", &["work/b"])]),
            document("work/b", &[("part_of", &["work/a"])]),
            document("work/c", &[("part_of", &["work/b"])]),
            document("work/d", &[("part_of", &["work/d"])]),
        ]);
        assert_eq!(
            drawn(&circle),
            ["work/a: work/a", "work/b: work/b work/c", "work/d: work/d"]
        );
    }

    #[test]
    fn a_document_goes_to_the_work_it_is_linked_with_from_either_side() {
        let linked = folder(vec![
            document("work/claims", &[("uses", &["systems/ledger"])]),
            document(
                "work/check",
                &[
                    ("part_of", &["work/claims"]),
                    ("needs", &["decisions/limit"]),
                ],
            ),
            document("systems/ledger", &[]),
            document("decisions/limit", &[]),
            document("decisions/vendor", &[("about", &["work/check"])]),
            document("commitments/export", &[("about", &["work/claims"])]),
            document("goals/faster", &[("changes", &["work/claims"])]),
        ]);
        assert_eq!(
            drawn(&linked),
            [
                "work/claims: work/claims work/check decisions/limit decisions/vendor systems/ledger commitments/export goals/faster"
            ]
        );
    }

    #[test]
    fn only_a_decision_or_a_commitment_looks_two_links_away_and_never_three() {
        let mut far = folder(vec![
            document("work/claims", &[("uses", &["systems/ledger"])]),
            document("systems/ledger", &[]),
            document("decisions/limit", &[("about", &["systems/ledger"])]),
            document("commitments/access", &[("about", &["systems/ledger"])]),
            // Through the decision, which is itself two links away.
            document("commitments/memo", &[("about", &["decisions/limit"])]),
            // A goal's own word is `changes`; what pulls against it says nothing of a work.
            document("goals/faster", &[("changes", &["work/claims"])]),
            document("goals/cheaper", &[("pulls_against", &["goals/faster"])]),
        ]);
        far.not_known = vec![missing("commitments/memo"), missing("goals/cheaper")];
        assert_eq!(
            drawn(&far),
            [
                "work/claims: work/claims decisions/limit systems/ledger commitments/access goals/faster"
            ]
        );
        assert_eq!(
            by_work(&far).unattached,
            [
                "organization/commitments/memo",
                "organization/goals/cheaper"
            ]
        );
    }

    #[test]
    fn a_role_or_a_unit_belongs_to_no_work_whatever_names_it() {
        let mut people = folder(vec![
            document("work/claims", &[("done_by", &["roles/lead", "units/team"])]),
            document("roles/lead", &[("in", &["units/team"])]),
            document("units/team", &[]),
            document("systems/ledger", &[("owned_by", &["roles/lead"])]),
        ]);
        assert_eq!(drawn(&people), ["work/claims: work/claims"]);
        // Without a finding none of them is on the page at all.
        assert!(by_work(&people).unattached.is_empty());
        people.not_known = vec![missing("roles/lead")];
        people.accounts_differ = vec![differ("systems/ledger", "owned_by")];
        assert_eq!(
            by_work(&people).unattached,
            ["organization/systems/ledger", "organization/roles/lead"]
        );
    }

    #[test]
    fn a_tie_takes_the_first_work_by_slug_whatever_the_findings_and_names_the_others() {
        let documents = || {
            vec![
                document("work/refunds", &[("uses", &["systems/db"])]),
                document("work/intake", &[("uses", &["systems/db"])]),
                document("systems/db", &[]),
            ]
        };
        let mut tie = folder(documents());
        let shown = [
            "work/intake: work/intake systems/db+work/refunds",
            "work/refunds: work/refunds",
        ];
        assert_eq!(drawn(&tie), shown);
        // The other work now holds the pressing finding: it leads, and the document stays.
        tie.accounts_differ = vec![differ("work/refunds", "takes")];
        assert_eq!(drawn(&tie), [shown[1], shown[0]]);
        // One more link wins over the slug.
        let mut more = documents();
        more.push(document(
            "work/pay",
            &[("part_of", &["work/refunds"]), ("uses", &["systems/db"])],
        ));
        assert_eq!(
            drawn(&folder(more)),
            [
                "work/intake: work/intake",
                "work/refunds: work/refunds work/pay systems/db+work/intake"
            ]
        );
    }

    #[test]
    fn an_answer_that_no_longer_stands_or_names_no_document_joins_nothing() {
        let mut gone = folder(vec![
            document("work/claims", &[("uses", &["systems/not-here"])]),
            document("decisions/limit", &[]),
        ]);
        gone.documents[0].relations.push(OverviewRelation {
            says: "about".to_string(),
            one: false,
            answers: vec![answer("work/claims", false)],
        });
        gone.not_known = vec![missing("decisions/limit")];
        assert_eq!(drawn(&gone), ["work/claims: work/claims"]);
        assert_eq!(by_work(&gone).unattached, ["organization/decisions/limit"]);
    }

    #[test]
    fn the_steps_of_a_work_stand_in_the_order_the_flow_walks_them() {
        let part_of: (&str, &[&str]) = ("part_of", &["work/orders"]);
        let steps = folder(vec![
            document("work/orders", &[]),
            document("work/merge", &[part_of]),
            document("work/ship", &[part_of]),
            document("work/pack", &[part_of, ("then", &["work/ship"])]),
            document("work/take", &[part_of, ("then", &["work/pack"])]),
        ]);
        assert_eq!(
            drawn(&steps),
            ["work/orders: work/orders work/take work/pack work/ship work/merge"]
        );
    }

    #[test]
    fn the_most_pressing_kind_leads_then_the_more_of_it() {
        let mut busy = folder(
            ["a", "b", "c", "d", "e", "f"]
                .iter()
                .map(|name| document(&format!("work/{name}"), &[]))
                .collect(),
        );
        busy.accounts_differ = vec![
            differ("work/e", "takes"),
            differ("work/f", "takes"),
            differ("work/f", "steps"),
        ];
        busy.past_due = vec![late("work/d")];
        busy.not_known = vec![missing("work/b")];
        busy.documents[2].open_questions = vec![
            OpenQuestion {
                text: "Who?".to_string(),
                ask: None,
            },
            OpenQuestion {
                text: "When?".to_string(),
                ask: None,
            },
        ];
        assert_eq!(
            works(&busy),
            ["work/f", "work/e", "work/d", "work/c", "work/b", "work/a"]
        );
    }
}
