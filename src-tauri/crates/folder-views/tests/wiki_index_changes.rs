//! A wiki index that followed 200 random batches of changes equals the one made whole of the same
//! pages, after every one of them.

mod support;

use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use folder_views::{
    AgentFindings, NameOrder, ReaderClock, SourceDoubt, WikiEntry, WikiGroup, WikiIndex, WikiPage,
};
use serde::Deserialize;
use support::{Draws, HeldWikiPage, name_order, recorded};

const BATCHES: usize = 200;

const CODES: [&str; 5] = [
    "uncited-fact",
    "missing-field:title",
    "orphan-page",
    "bad-citation:3",
    "dangling-wikilink",
];

/// A wiki page with what its checks say now.
#[derive(Debug, Clone)]
struct JudgedPage {
    page: HeldWikiPage,
    agent: AgentFindings,
    doubt: Option<SourceDoubt>,
}

impl JudgedPage {
    fn row(&self) -> WikiPage<'_, String> {
        WikiPage {
            slug: &self.page.0,
            title: &self.page.1,
            compiled_at: self.page.2.as_deref(),
            checks: &self.page.4,
            agent: self.agent,
            doubt: self.doubt,
        }
    }

    fn judge(&mut self, draws: &mut Draws) {
        self.agent = AgentFindings {
            disagreement: draws.one_in(8),
            superseded: draws.one_in(8),
        };
        self.doubt = *draws.pick(&[
            None,
            None,
            Some(SourceDoubt::Stale),
            Some(SourceDoubt::Unhashed),
        ]);
        let codes = (0..draws.below(3)).map(|_| (*draws.pick(&CODES)).to_string());
        self.page.4 = codes.collect();
    }
}

#[test]
fn the_wiki_index_follows_every_change_and_the_clock() {
    #[derive(Deserialize)]
    struct Pages {
        wiki: Vec<HeldWikiPage>,
    }
    #[derive(Deserialize)]
    struct Larger {
        input: Pages,
    }
    const HOUR_MS: i64 = 3_600_000;
    let names: NameOrder = name_order("ko");
    let pool = recorded::<Larger>("generated-2000").input.wiki;
    let mut draws = Draws(5);
    let mut now_ms = 1_790_000_000_000;
    // Around the size where a group stops being shown whole.
    let mut pages: BTreeMap<String, JudgedPage> = BTreeMap::new();
    for page in pool.iter().take(195) {
        let page = JudgedPage {
            page: page.clone(),
            agent: AgentFindings::default(),
            doubt: None,
        };
        pages.insert(page.page.0.clone(), page);
    }
    let clock = |now_ms| ReaderClock {
        now_ms,
        offset_minutes: &|_| 540,
    };
    let seen = |index: &WikiIndex| -> Vec<(WikiGroup, usize, Vec<WikiEntry>, Vec<WikiEntry>)> {
        let entries =
            |list: &[Arc<WikiEntry>]| list.iter().map(|entry| (**entry).clone()).collect();
        let groups = index.groups().into_iter().map(|view| {
            let whole = entries(index.group(view.group));
            (view.group, view.count, entries(view.shown), whole)
        });
        groups.collect()
    };
    let mut index = WikiIndex::new(names, clock(now_ms), pages.values().map(JudgedPage::row));
    for batch in 0..BATCHES {
        let before = seen(&index);
        now_ms += i64::try_from(draws.below(30)).expect("a few hours") * HOUR_MS;
        let mut removed = Vec::new();
        let mut saved = BTreeSet::new();
        for _ in 0..draws.below(6) {
            let held: Vec<String> = pages.keys().cloned().collect();
            let slug = draws.pick(&held).clone();
            match draws.below(3) {
                0 => {
                    pages.remove(&slug);
                    saved.remove(&slug);
                    removed.push(slug);
                }
                1 => {
                    let mut page = JudgedPage {
                        page: draws.pick(&pool).clone(),
                        agent: AgentFindings::default(),
                        doubt: None,
                    };
                    // Some dates lie a few days past the clock and are reached later.
                    let day = 21 + draws.below(9);
                    if draws.one_in(2) {
                        page.page.2 = Some(format!("2026-09-{day}T10:00:00Z"));
                    }
                    page.judge(&mut draws);
                    saved.insert(page.page.0.clone());
                    pages.insert(page.page.0.clone(), page);
                }
                _ => {
                    if let Some(page) = pages.get_mut(&slug) {
                        page.judge(&mut draws);
                        saved.insert(slug);
                    }
                }
            }
        }
        let updated = index.update(
            clock(now_ms),
            removed.iter().map(String::as_str),
            saved.iter().map(|slug| pages[slug].row()),
        );
        let whole = WikiIndex::new(names, clock(now_ms), pages.values().map(JudgedPage::row));
        let (ours, theirs) = (seen(&index), seen(&whole));
        assert_eq!(ours, theirs, "batch {batch}");
        for (group, _, _, rows) in ours {
            if !updated.contains(&group) {
                let kept = before.iter().find(|held| held.0 == group);
                assert_eq!(
                    Some(&rows),
                    kept.map(|held| &held.3),
                    "batch {batch}, {group:?}"
                );
            }
        }
    }
}
