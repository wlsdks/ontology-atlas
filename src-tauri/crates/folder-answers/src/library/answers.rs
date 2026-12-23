//! Where each saved answer stands among the answers to its question: a revision names the answer it
//! replaces, so a question has one current answer, or several when two revisions replaced one.

use std::cmp::Ordering;
use std::collections::HashMap;
use std::sync::Arc;

use answer_format::utf16;
use open_folder::DocumentRow;
use serde::Serialize;
#[cfg(feature = "typescript")]
use ts_rs::TS;
use vault_document::frontmatter::{Frontmatter, Value};

use super::pages::{LibraryPage, is_answer};

/// Why an answer's history cannot be followed to its first answer.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "kebab-case")]
pub enum AnswerHistoryProblem {
    /// It names no saved answer, or one of another question.
    Invalid,
    /// An answer it goes back to is not in the folder.
    Missing,
    Cycle,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(feature = "typescript", derive(TS))]
#[serde(rename_all = "camelCase")]
pub struct AnswerStanding {
    /// The current answer in its place; of several, the newest.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub replaced_by: Option<Arc<str>>,
    /// Of a current answer, the ones it replaced, newest first.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(feature = "typescript", ts(optional, as = "Option<Vec<Arc<str>>>"))]
    pub earlier: Vec<Arc<str>>,
    /// The current answers to its question, more than one when two revisions replaced one answer.
    pub alternatives: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(feature = "typescript", ts(optional))]
    pub history_problem: Option<AnswerHistoryProblem>,
}

struct Answer<'a> {
    slug: &'a Arc<str>,
    compiled_at: &'a str,
    thread: &'a str,
    /// The answer it replaces, when that one is here and answers the same question.
    parent: Option<usize>,
    problem: Option<AnswerHistoryProblem>,
}

enum Reference<'a> {
    None,
    Invalid,
    To(&'a str),
}

fn reference<'a>(frontmatter: &'a Frontmatter, key: &str) -> Reference<'a> {
    match frontmatter.get(key) {
        None => Reference::None,
        Some(Value::Text(slug)) if is_answer_slug(slug) => Reference::To(slug),
        Some(_) => Reference::Invalid,
    }
}

fn is_answer_slug(slug: &str) -> bool {
    is_answer(slug)
        && !slug.contains(['\\', '\0'])
        && slug.strip_suffix(".md").is_none()
        && slug
            .split('/')
            .all(|part| !part.is_empty() && part != "." && part != "..")
}

/// The standing of each saved answer among `pages`, by slug. O(answers), and O(earlier answers) of
/// each current one.
pub(super) fn standings<'a>(
    answers: impl IntoIterator<Item = (&'a DocumentRow, &'a LibraryPage)>,
) -> HashMap<Arc<str>, AnswerStanding> {
    let notes: Vec<(&DocumentRow, &LibraryPage)> = answers.into_iter().collect();
    let at: HashMap<&str, usize> = notes
        .iter()
        .enumerate()
        .map(|(index, (note, _))| (&*note.slug, index))
        .collect();
    let mut answers: Vec<Answer<'_>> = notes
        .iter()
        .map(|(note, page)| {
            let (thread, problem) = match reference(&note.frontmatter, "answer_thread") {
                Reference::To(thread) => (thread, None),
                Reference::None => (&*note.slug, None),
                Reference::Invalid => (&*note.slug, Some(AnswerHistoryProblem::Invalid)),
            };
            Answer {
                slug: &note.slug,
                compiled_at: page.compiled_at.as_deref().unwrap_or_default(),
                thread,
                parent: None,
                problem,
            }
        })
        .collect();
    for (index, (note, _)) in notes.iter().enumerate() {
        let (parent, problem) = match reference(&note.frontmatter, "answer_previous") {
            Reference::None => (None, None),
            Reference::Invalid => (None, Some(AnswerHistoryProblem::Invalid)),
            Reference::To(slug) => match at.get(slug) {
                None => (None, Some(AnswerHistoryProblem::Missing)),
                Some(&parent) if is_one_question(&answers, index, parent) => (Some(parent), None),
                Some(_) => (None, Some(AnswerHistoryProblem::Invalid)),
            },
        };
        if let Some(answer) = answers.get_mut(index) {
            answer.parent = parent;
            answer.problem = answer.problem.or(problem);
        }
    }
    hand_down_problems(&mut answers);
    settle(&answers)
}

fn is_one_question(answers: &[Answer<'_>], one: usize, other: usize) -> bool {
    let thread = |index: usize| answers.get(index).map(|answer| answer.thread);
    thread(one) == thread(other)
}

/// Gives each answer the problem of the history it goes back to, and takes the parent of each in a
/// circle: none of those replaces another. O(answers).
fn hand_down_problems(answers: &mut [Answer<'_>]) {
    #[derive(Clone, Copy, PartialEq)]
    enum Walk {
        Unseen,
        OnPath,
        Done,
    }
    let mut walked = vec![Walk::Unseen; answers.len()];
    for start in 0..answers.len() {
        let mut path = Vec::new();
        let mut cursor = Some(start);
        let mut problem = None;
        while let Some(index) = cursor {
            match walked.get(index) {
                Some(Walk::Unseen) => {}
                Some(Walk::OnPath) => {
                    problem = Some(AnswerHistoryProblem::Cycle);
                    break;
                }
                _ => {
                    problem = answers.get(index).and_then(|answer| answer.problem);
                    break;
                }
            }
            if let Some(walk) = walked.get_mut(index) {
                *walk = Walk::OnPath;
            }
            path.push(index);
            cursor = answers.get(index).and_then(|answer| answer.parent);
        }
        for index in path.into_iter().rev() {
            if let Some(answer) = answers.get_mut(index) {
                if problem == Some(AnswerHistoryProblem::Cycle) {
                    answer.parent = None;
                }
                problem = answer.problem.or(problem);
                answer.problem = problem;
            }
            if let Some(walk) = walked.get_mut(index) {
                *walk = Walk::Done;
            }
        }
    }
}

fn settle(answers: &[Answer<'_>]) -> HashMap<Arc<str>, AnswerStanding> {
    let mut is_replaced = vec![false; answers.len()];
    for parent in answers.iter().filter_map(|answer| answer.parent) {
        if let Some(replaced) = is_replaced.get_mut(parent) {
            *replaced = true;
        }
    }
    let mut current: Vec<&Answer<'_>> = answers
        .iter()
        .zip(&is_replaced)
        .filter_map(|(answer, replaced)| (!replaced).then_some(answer))
        .collect();
    current.sort_by(|left, right| newer_first(left, right));
    let mut alternatives: HashMap<&str, u32> = HashMap::new();
    for answer in &current {
        *alternatives.entry(answer.thread).or_default() += 1;
    }
    let mut standings: HashMap<Arc<str>, AnswerStanding> = HashMap::with_capacity(answers.len());
    for head in current {
        let of_thread = alternatives.get(head.thread).copied().unwrap_or(1);
        let mut earlier = Vec::new();
        let mut cursor = head.parent;
        while let Some(answer) = cursor.and_then(|index| answers.get(index)) {
            earlier.push(Arc::clone(answer.slug));
            standings
                .entry(Arc::clone(answer.slug))
                .or_insert_with(|| AnswerStanding {
                    replaced_by: Some(Arc::clone(head.slug)),
                    earlier: Vec::new(),
                    alternatives: of_thread,
                    history_problem: answer.problem,
                });
            cursor = answer.parent;
        }
        let standing = AnswerStanding {
            replaced_by: None,
            earlier,
            alternatives: of_thread,
            history_problem: head.problem,
        };
        standings.insert(Arc::clone(head.slug), standing);
    }
    standings
}

fn newer_first(left: &Answer<'_>, right: &Answer<'_>) -> Ordering {
    utf16::compare(right.compiled_at, left.compiled_at)
        .then_with(|| utf16::compare(left.slug, right.slug))
}
