//! Which concept a record outside the folder means that keeps a slug and the concept's `uid:`. A rename,
//! another kind and a merge change the slug and keep the uid. The app and the MCP server both ask this.

use std::collections::HashMap;
use std::sync::Arc;

use answer_format::whitespace::trim;
use ontology_graph::merged_uids;
use open_folder::DocumentRow;
use vault_document::schema::is_node_uid;

use super::EvidenceRows;

/// The uids of one folder's concepts.
#[derive(Debug, Clone, Default)]
pub struct ConceptNames {
    /// The note of each concept, by its file's slug and by the one it states; `None` where only two notes
    /// state it.
    notes: HashMap<Arc<str>, Option<Arc<str>>>,
    /// The note that has each uid or took it in; `None` where two do, and so neither is meant.
    by_uid: HashMap<Arc<str>, Option<Arc<str>>>,
    uids: HashMap<Arc<str>, Arc<str>>,
}

impl EvidenceRows {
    /// O(concepts) once; the rows keep it.
    pub fn concept_names(&self) -> Arc<ConceptNames> {
        let made = || Arc::new(self.names_of_concepts());
        self.names.get_or_init(made).clone()
    }

    fn names_of_concepts(&self) -> ConceptNames {
        let notes: HashMap<&str, &Arc<DocumentRow>> =
            self.notes.iter().map(|note| (&*note.slug, note)).collect();
        let own = self.concepts.iter().filter(|row| row.has_own_document);
        let own: Vec<&Arc<DocumentRow>> = own
            .filter_map(|row| notes.get(&*row.source).copied())
            .collect();
        let mut names = ConceptNames::default();
        for note in &own {
            if let Some(stated) = note.frontmatter.text("slug") {
                claim(&mut names.notes, trim(stated).into(), &note.slug);
            }
            let uid = note.frontmatter.text("uid").filter(|uid| is_node_uid(uid));
            if let Some(uid) = uid {
                let uid: Arc<str> = uid.into();
                claim(&mut names.by_uid, uid.clone(), &note.slug);
                names.uids.insert(note.slug.clone(), uid);
            }
        }
        // A file's own name goes before a slug that another note states.
        for note in &own {
            names
                .notes
                .insert(note.slug.clone(), Some(note.slug.clone()));
        }
        let mut taken_in = HashMap::new();
        for note in &own {
            let uids = merged_uids(&note.frontmatter).into_iter();
            for uid in uids.filter(|uid| is_node_uid(uid)) {
                claim(&mut taken_in, uid.into(), &note.slug);
            }
        }
        // A concept that still has its uid was not merged away.
        for (uid, note) in taken_in {
            names.by_uid.entry(uid).or_insert(note);
        }
        names
    }
}

fn claim(notes: &mut HashMap<Arc<str>, Option<Arc<str>>>, name: Arc<str>, note: &Arc<str>) {
    let holder = notes.entry(name).or_insert_with(|| Some(note.clone()));
    if holder.as_ref() != Some(note) {
        *holder = None;
    }
}

impl ConceptNames {
    /// The slug of the concept that has `uid` now. `None` where `slug` still leads to it, where no concept
    /// has it and where two do: the slug then stands as it is.
    pub fn slug_now(&self, slug: &str, uid: &str) -> Option<&str> {
        let note = self.by_uid.get(uid)?.as_ref()?;
        let leads_to = self.notes.get(slug).and_then(Option::as_ref);
        (leads_to != Some(note)).then_some(&**note)
    }

    /// The document of the concept `slug` leads to, by its file's name or by the slug it states; `None` too
    /// where two state the same.
    pub fn note_of(&self, slug: &str) -> Option<&str> {
        self.notes.get(slug)?.as_deref()
    }

    /// The uid of the concept `slug` leads to; `None` too where another concept has the same.
    pub fn uid_of(&self, slug: &str) -> Option<&str> {
        let note = self.notes.get(slug)?.as_ref()?;
        let uid = self.uids.get(note)?;
        let holder = self.by_uid.get(uid)?.as_ref()?;
        (holder == note).then_some(&**uid)
    }
}

#[cfg(test)]
mod tests {
    use super::super::tests::rows;

    const CART: &str = "01890f3e-7b5d-4c0a-8f14-123456789abc";
    const PAY: &str = "11890f3e-7b5d-4c0a-8f14-123456789abc";
    const GONE: &str = "21890f3e-7b5d-4c0a-8f14-123456789abc";

    fn note(more: &str) -> String {
        format!("---\nkind: capability\ntitle: A\n{more}\n---\n")
    }

    fn names(notes: &[(&str, String)]) -> std::sync::Arc<super::ConceptNames> {
        let notes: Vec<(&str, &str)> = notes.iter().map(|(at, text)| (*at, &**text)).collect();
        rows(&notes).concept_names()
    }

    #[test]
    fn a_uid_leads_to_the_concept_that_has_it_or_took_it_in() {
        let map = names(&[
            ("capabilities/basket.md", note(&format!("uid: {CART}"))),
            (
                "capabilities/cart.md",
                note(&format!("uid: {PAY}\nmerged_uids: [{CART}, {GONE}]")),
            ),
        ]);
        let cart = "capabilities/cart";
        assert_eq!(map.slug_now(cart, CART), Some("capabilities/basket"));
        assert_eq!(map.slug_now("capabilities/gone", GONE), Some(cart));
        assert_eq!(map.slug_now(cart, GONE), None, "it leads there");
        assert_eq!(map.slug_now(cart, PAY), None);
        assert_eq!(map.uid_of(cart), Some(PAY));
        let unknown = "31890f3e-7b5d-4c0a-8f14-123456789abc";
        assert_eq!(map.slug_now(cart, unknown), None);
    }

    #[test]
    fn a_uid_two_notes_have_or_took_in_decides_nothing() {
        let both = format!("uid: {CART}\nmerged_uids: [{GONE}]");
        let map = names(&[
            ("capabilities/one.md", note(&both)),
            ("capabilities/two.md", note(&both)),
        ]);
        assert_eq!(map.slug_now("capabilities/cart", CART), None);
        assert_eq!(map.slug_now("capabilities/cart", GONE), None);
        assert_eq!(map.uid_of("capabilities/one"), None);
        assert_eq!(map.uid_of("capabilities/two"), None);
    }

    #[test]
    fn a_copy_of_a_note_makes_its_uids_undecided_until_it_has_its_own() {
        let first = note(&format!(
            "slug: capabilities/cart\nuid: {CART}\nmerged_uids: [{GONE}]"
        ));
        let cart = "capabilities/cart";
        let map = names(&[
            ("capabilities/cart.md", first.clone()),
            ("capabilities/cart-2.md", first.clone()),
        ]);
        assert_eq!(map.uid_of(cart), None);
        assert_eq!(map.slug_now("capabilities/old", CART), None);
        assert_eq!(map.slug_now("capabilities/old", GONE), None);
        let own = note(&format!("slug: capabilities/cart\nuid: {PAY}"));
        let map = names(&[
            ("capabilities/cart.md", first),
            ("capabilities/cart-2.md", own),
        ]);
        assert_eq!(map.uid_of(cart), Some(CART), "the file has the name");
        assert_eq!(map.slug_now("capabilities/old", CART), Some(cart));
    }

    #[test]
    fn a_slug_only_two_notes_state_has_no_uid_and_a_name_like_another_is_another() {
        let stated = |uid: &str| note(&format!("slug: capabilities/mail\nuid: {uid}"));
        let map = names(&[
            ("capabilities/post.md", stated(CART)),
            ("capabilities/letter.md", stated(PAY)),
        ]);
        let mail = "capabilities/mail";
        assert_eq!(map.uid_of(mail), None);
        assert_eq!(map.slug_now(mail, CART), Some("capabilities/post"));
        assert_eq!(map.slug_now(mail, PAY), Some("capabilities/letter"));
        for like in [
            "capabilities/pos",
            "capabilities/post-2",
            "elements/post",
            "post",
        ] {
            assert_eq!(map.uid_of(like), None, "{like}");
        }
    }

    #[test]
    fn a_slug_the_note_states_leads_to_it_and_a_uid_of_another_shape_is_none() {
        let map = names(&[
            (
                "capabilities/post.md",
                note(&format!("slug: capabilities/mail\nuid: {CART}")),
            ),
            ("capabilities/pay.md", note("uid: pay-1")),
        ]);
        assert_eq!(map.uid_of("capabilities/mail"), Some(CART));
        assert_eq!(map.slug_now("capabilities/mail", CART), None);
        assert_eq!(
            map.slug_now("capabilities/old", CART),
            Some("capabilities/post")
        );
        assert_eq!(map.uid_of("capabilities/pay"), None);
    }
}
