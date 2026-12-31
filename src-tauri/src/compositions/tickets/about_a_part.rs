//! Whether a ticket is about a part of the code. The panel of a concept, the list of its tickets and the
//! Wiki's lines from tickets all take this answer.

use std::collections::HashSet;

use confined_files::composed_name;
use work_tickets::{ConceptUid, Mention, Scope, Ticket};

use super::reads::NamesNow;

/// What of a ticket says which parts it is about: the places it may change, those it was widened to later
/// included. What it must not change says nothing.
#[derive(Debug, Default)]
pub(super) struct Places(Box<[Place]>);

#[derive(Debug)]
enum Place {
    /// From the top of the repository and with no `/` at its end; the top itself is empty.
    Path(Box<str>),
    Concept {
        slug: Box<str>,
        /// Which concept the slug meant where it was written, if the ticket says so. The map is asked with it
        /// each time, as what it leads to changes and the ticket does not.
        uid: Option<Box<str>>,
    },
}

impl Places {
    pub(super) fn of(ticket: &Ticket) -> Self {
        let began = ticket.may_change.iter().map(|it| (Mention::Plan, it));
        let widened = ticket.widened.iter().flat_map(|more| {
            let places = more.may_change.iter();
            places.map(|it| (Mention::Widened(more.at), it))
        });
        let places = began.chain(widened);
        Self(
            places
                .filter_map(|(mention, scope)| place(scope, |slug| ticket.meant(mention, slug)))
                .collect(),
        )
    }

    /// What it takes of memory, about.
    pub(super) fn bytes(&self) -> usize {
        let texts = self.0.iter().map(|place| match place {
            Place::Path(path) => path.len(),
            Place::Concept { slug, uid } => slug.len() + uid.as_ref().map_or(0, |uid| uid.len()),
        });
        size_of_val(&*self.0) + texts.sum::<usize>()
    }

    /// O(places × their depth), however much code the part has.
    pub(super) fn is_about(&self, part: &Part, names: &NamesNow) -> bool {
        self.0.iter().any(|place| match place {
            Place::Path(path) => part.has_path(path),
            Place::Concept { slug, uid } => {
                let now = names.of(slug, uid.as_deref());
                now.is_some() && now == part.concept.as_deref()
            }
        })
    }
}

/// `None` for a concept that is known to be gone.
fn place<'a>(scope: &Scope, meant: impl Fn(&str) -> Option<&'a ConceptUid>) -> Option<Place> {
    match scope {
        Scope::Path(path) => Some(Place::Path(trimmed(path).into())),
        Scope::Concept(slug) => Some(Place::Concept {
            slug: slug.as_str().into(),
            uid: meant(slug).map(|one| one.uid().into()),
        }),
        Scope::LostConcept(_) => None,
    }
}

/// `./` is the top.
fn trimmed(path: &str) -> &str {
    let path = path.trim_end_matches('/');
    if path == "." { "" } else { path }
}

/// A part of the code, as tickets are asked about it.
#[derive(Debug, Default)]
pub(super) struct Part {
    /// The slug of its document.
    concept: Option<String>,
    /// Its files and folders.
    code: HashSet<String>,
    /// The folders that hold some of it and still say where. One at the top of the repository, as `src/`,
    /// holds half of all there is, and a ticket that names no more is about none of it.
    around: HashSet<String>,
}

impl Part {
    /// `code` from the top of the repository.
    pub(super) fn concept(slug: &str, code: impl Iterator<Item = String>) -> Self {
        Self {
            concept: Some(slug.to_string()),
            ..Self::code(code)
        }
    }

    /// `.` is the top itself, and what lies below it is other parts.
    pub(super) fn folder(path: &str) -> Self {
        match trimmed(path) {
            "" => Self {
                around: HashSet::from([String::new()]),
                ..Self::default()
            },
            path => Self::code(std::iter::once(composed_name(path).into_owned())),
        }
    }

    fn code(code: impl Iterator<Item = String>) -> Self {
        let code: HashSet<String> = code.collect();
        let around = code.iter().flat_map(|path| above(path));
        let around = around.filter(|folder| folder.contains('/'));
        Self {
            concept: None,
            around: around.map(str::to_string).collect(),
            code,
        }
    }

    /// Whether `path` is, lies in or holds a path of its code.
    fn has_path(&self, path: &str) -> bool {
        self.around.contains(path)
            || self.code.contains(path)
            || above(path).any(|folder| self.code.contains(folder))
    }
}

/// The folders that hold `path`, the nearest first and the top, which is empty, last.
fn above(path: &str) -> impl Iterator<Item = &str> {
    std::iter::successors(Some(path), |path| {
        (!path.is_empty()).then(|| path.rsplit_once('/').map_or("", |(folder, _)| folder))
    })
    .skip(1)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn is_about(part: &Part, place: &str) -> bool {
        let scope = Scope::of(place).unwrap();
        let places = Places(super::place(&scope, |_| None).into_iter().collect());
        places.is_about(part, &NamesNow::untold())
    }

    fn concept(code: &[&str]) -> Part {
        Part::concept("capabilities/cart", code.iter().map(ToString::to_string))
    }

    #[test]
    fn a_ticket_is_about_a_concept_by_its_name_and_by_what_is_lies_in_or_holds_its_code() {
        let cart = concept(&["src/shop/cart", "src/shop/till.ts"]);
        for (place, is) in [
            ("capabilities/cart", true),
            ("capabilities/cart-lines", false),
            ("src/shop/till.ts", true),
            ("src/shop/cart/", true),
            ("src/shop/cart", true),
            ("src/shop/cart/lines/add.ts", true),
            ("src/shop/", true),
            ("src/shop", true),
            ("src/", false),
            ("src", false),
            ("./", false),
            ("src/sho/", false),
            ("src/shopping/", false),
            ("src/shop/cart-lines/", false),
            ("src/shop/till.tsx", false),
            ("docs/", false),
        ] {
            assert_eq!(is_about(&cart, place), is, "{place}");
        }
    }

    #[test]
    fn a_folder_at_the_top_counts_where_the_code_is_that_folder_or_holds_it() {
        let shop = concept(&["shop"]);
        assert!(is_about(&shop, "shop/"));
        assert!(is_about(&shop, "shop/cart/add.ts"));
        assert!(!is_about(&shop, "shopping/"));
        let all = concept(&[""]);
        assert!(is_about(&all, "shop/"));
        assert!(is_about(&all, "./"));
    }

    #[test]
    fn a_concept_whose_code_nobody_tells_has_the_tickets_that_name_it() {
        let cart = concept(&[]);
        assert!(is_about(&cart, "capabilities/cart"));
        assert!(!is_about(&cart, "src/shop/cart/"));
        assert!(!is_about(&cart, "./"));
    }

    #[test]
    fn a_folder_of_the_wiki_is_a_part_and_the_top_is_no_name_for_all_below_it() {
        let pay = Part::folder("src/pay");
        assert!(is_about(&pay, "src/pay/till.ts"));
        assert!(is_about(&pay, "src/pay"));
        assert!(!is_about(&pay, "src/payment"));
        assert!(!is_about(&pay, "src/"));
        let top = Part::folder(".");
        assert!(is_about(&top, "./"));
        assert!(!is_about(&top, "src/pay/till.ts"));
    }
}
