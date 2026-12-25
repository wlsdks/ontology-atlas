//! Pairs a document that went with the one it became, by one rule for a commit, the uncommitted
//! folder and a history row's word counts, so all three say the same thing.

use vault_document::Document;

use super::document_change::word_bags;
use super::words::Vocabulary;

/// Half the words, as Git's own rename detection asks half the lines.
const SAME_DOCUMENT: f64 = 0.5;
/// Past this many gone-by-new comparisons only an unchanged `uid` or text pairs two names.
const MAX_COMPARISONS: usize = 2_500;

struct Candidate<'a> {
    at: usize,
    text: &'a str,
    uid: Option<String>,
}

impl<'a> Candidate<'a> {
    fn of(&(at, text): &(usize, &'a str)) -> Self {
        let uid = Document::from_text(text)
            .frontmatter()
            .text("uid")
            .filter(|uid| !uid.is_empty())
            .map(str::to_string);
        Self { at, text, uid }
    }
}

/// `(gone, new)` places of one document: the same `uid`, else the same text, else at least half its
/// words where the two do not name different uids.
pub(super) fn renamed_pairs(gone: &[(usize, &str)], new: &[(usize, &str)]) -> Vec<(usize, usize)> {
    if gone.is_empty() || new.is_empty() {
        return Vec::new();
    }
    let mut gone: Vec<Candidate<'_>> = gone.iter().map(Candidate::of).collect();
    let mut new: Vec<Candidate<'_>> = new.iter().map(Candidate::of).collect();
    let mut pairs = Vec::new();
    take_pairs(&mut gone, &mut new, &mut pairs, |before, after| {
        before.uid.is_some() && before.uid == after.uid
    });
    take_pairs(&mut gone, &mut new, &mut pairs, |before, after| {
        !before.text.trim().is_empty() && before.text == after.text
    });
    if gone.len() * new.len() > MAX_COMPARISONS {
        return pairs;
    }

    let mut vocabulary = Vocabulary::default();
    let gone_bags = word_bags(gone.iter().map(|candidate| candidate.text), &mut vocabulary);
    let new_bags = word_bags(new.iter().map(|candidate| candidate.text), &mut vocabulary);
    let mut alike: Vec<(f64, usize, usize)> = Vec::new();
    for (before, before_bag) in gone.iter().zip(&gone_bags) {
        for (after, after_bag) in new.iter().zip(&new_bags) {
            if before.uid.is_some() && after.uid.is_some() {
                continue;
            }
            let likeness = before_bag.likeness(after_bag);
            if likeness >= SAME_DOCUMENT {
                alike.push((likeness, before.at, after.at));
            }
        }
    }
    alike.sort_by(|a, b| b.0.total_cmp(&a.0));
    for (_, before, after) in alike {
        if !pairs.iter().any(|pair| pair.0 == before || pair.1 == after) {
            pairs.push((before, after));
        }
    }
    pairs
}

fn take_pairs(
    gone: &mut Vec<Candidate<'_>>,
    new: &mut Vec<Candidate<'_>>,
    pairs: &mut Vec<(usize, usize)>,
    same: impl Fn(&Candidate<'_>, &Candidate<'_>) -> bool,
) {
    gone.retain(|before| {
        let Some(found) = new.iter().position(|after| same(before, after)) else {
            return true;
        };
        pairs.push((before.at, new.remove(found).at));
        false
    });
}
