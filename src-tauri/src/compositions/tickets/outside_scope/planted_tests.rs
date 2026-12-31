//! A shop whose tickets were merged, with a map of its own beside it.

use std::fmt::Write as _;
use std::path::PathBuf;

use atlas_contract::Moment;
use serde_json::{Value, json};

use crate::compositions::tickets::operations::{TicketsOfLine, TicketsOutsideScope};
use crate::compositions::tickets::reads::now_ms;
use crate::compositions::tickets::shop_tests::{Background, RealMap, Shop, held_map};

pub(crate) const PAY: &str = "01890f3e-7b5d-4c0a-8f14-123456789abc";
pub(crate) const COINS: &str = "11890f3e-7b5d-4c0a-8f14-123456789abc";
const DAY: i64 = 24 * 60 * 60 * 1000;

/// The two commits a change lies between.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct Change(pub(crate) String, pub(crate) String);

pub(crate) struct Merged<'a> {
    pub(crate) scope: &'a [&'a str],
    pub(crate) change: &'a Change,
    /// How long ago it landed.
    pub(crate) days: i64,
    /// Lines of `concept_uids`.
    pub(crate) uids: &'a [&'a str],
}

impl Merged<'_> {
    fn text(&self, number: usize) -> String {
        let landed =
            Moment::at_epoch_ms(now_ms() - self.days * DAY + i64::try_from(number).unwrap());
        let landed = serde_json::to_value(landed).unwrap();
        let Change(base, commit) = self.change;
        let mut text = format!(
            "---\nformat: ontology-atlas-ticket/v1\nnumber: {number}\n\
             id: 55613023-8ad3-461a-ae45-cc4ed55abdb1\nwritten_by: agent\n\
             written: 2025-12-29T14:57:44Z\nbegan: 2025-12-29T14:57:44Z\nagent: claude-code\n\
             branch: feat/work{number}\nfolder: /work{number}\nbase: {base}\ncommit: {commit}\n\
             landed: {commit}\nlanded_at: {}\nasked_is: my_summary\nmay_change:\n",
            landed.as_str().unwrap()
        );
        for place in self.scope {
            writeln!(text, "  - {place}").unwrap();
        }
        if !self.uids.is_empty() {
            text.push_str("concept_uids:\n");
            for uid in self.uids {
                writeln!(text, "  - {uid}").unwrap();
            }
        }
        writeln!(text, "---\n# Work {number}\n\nDo the work.").unwrap();
        text
    }
}

impl Shop {
    /// A shop that keeps what it reads, and reads at once.
    pub(crate) fn with_background() -> Self {
        let shop = Self::new();
        let cache = shop.at("cache");
        shop.plays(|played| {
            played.cache = Some(cache);
            played.background = Background::Runs;
        });
        shop
    }

    pub(crate) fn does_what_is_held(&self) {
        let mut works = Vec::new();
        self.plays(|played| {
            if let Background::Holds(held) = &mut played.background {
                works.append(held);
            }
        });
        for work in works {
            work();
        }
    }

    /// One commit that changes each of `files`.
    pub(crate) fn change(&self, files: &[&str]) -> Change {
        let base = self.git("shop", &["rev-parse", "HEAD"]);
        for file in files {
            self.write("shop", file, &uuid::Uuid::new_v4().to_string());
        }
        self.git("shop", &["add", "-A"]);
        self.git("shop", &["commit", "-qm", "change"]);
        Change(base, self.git("shop", &["rev-parse", "HEAD"]))
    }

    pub(crate) fn file_of_ticket(&self, number: usize) -> PathBuf {
        self.store().folder().join(format!("T-{number}.md"))
    }

    pub(crate) fn merged(&self, number: usize, merged: &Merged<'_>) {
        let file = self.file_of_ticket(number);
        std::fs::create_dir_all(file.parent().unwrap()).unwrap();
        std::fs::write(file, merged.text(number)).unwrap();
    }

    /// Each note with its frontmatter, in place of the map there was.
    pub(crate) fn maps(&self, notes: &[(&str, &str)]) {
        self.maps_in("map", notes);
    }

    pub(crate) fn maps_in(&self, folder: &str, notes: &[(&str, &str)]) {
        let vault = self.at(folder);
        let _none_yet = std::fs::remove_dir_all(&vault);
        std::fs::create_dir_all(&vault).unwrap();
        for (slug, more) in notes {
            let note = format!("---\nkind: capability\ntitle: A\n{more}\n---\n");
            self.write(folder, &format!("{slug}.md"), &note);
        }
        let map = RealMap::of(&vault, &self.at("shop"));
        self.plays(|played| played.map = Some(map));
    }

    /// The answer once all is read, over the map there is.
    pub(crate) fn outside(&self) -> Value {
        self.outside_on(&held_map())
    }

    pub(crate) fn outside_on(&self, map: &Value) -> Value {
        loop {
            let told = self.told::<TicketsOutsideScope>(json!({ "map": map }));
            if told["kind"] != "reading" {
                return told;
            }
        }
    }

    pub(crate) fn of_line(&self, from: &Value, to: &Value, skip: usize) -> Value {
        let asked = json!({ "map": held_map(), "from": from, "to": to, "skip": skip });
        self.told::<TicketsOfLine>(asked)
    }
}

pub(crate) fn concept(slug: &str) -> Value {
    json!({ "kind": "concept", "concept": slug })
}

pub(crate) fn folder(path: &str) -> Value {
    json!({ "kind": "folder", "folder": path })
}

/// Tickets 1 to 10 are for `scope`, of which the first six changed `api/webhooks/` too; the other thirty stay
/// in `lib/`. Every one changed tests, documents and translations outside its scope.
pub(crate) fn planted(shop: &Shop, scope: &str, uids: &[&str]) {
    let along = [
        "tests/shop.test.ts",
        "docs/shop.md",
        "messages/ko/shop.json",
    ];
    let with = |files: &[&str]| shop.change(&[files, &along].concat());
    let left = with(&["src/pay/till.ts", "api/webhooks/in.ts"]);
    let stayed = with(&["src/pay/till.ts"]);
    let elsewhere = with(&["lib/names.ts"]);
    for number in 1..=40 {
        let (scope, change) = match number {
            1..=6 => (scope, &left),
            7..=10 => (scope, &stayed),
            _ => ("lib/", &elsewhere),
        };
        let merged = Merged {
            scope: &[scope],
            change,
            days: 1,
            uids: if number <= 10 { uids } else { &[] },
        };
        shop.merged(number, &merged);
    }
}

pub(crate) fn line(from: &Value, to: &Value, changed: usize, of: usize) -> Value {
    json!({ "from": from, "to": to, "changed": changed, "of": of, "work": { "kind": "none" } })
}
