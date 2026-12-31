//! The slugs that lead to one note and to no other.

use answer_format::whitespace::trim;

use crate::loaded_document::LoadedDocument;
use crate::schema::is_node_uid;

/// A note that is renamed or merged, as it stood before.
#[derive(Debug, Clone, Copy)]
pub struct NoteBefore<'a> {
    /// The slug of its file.
    pub file: &'a str,
    /// Its own `slug:`.
    pub stated: Option<&'a str>,
    pub uid: Option<&'a str>,
}

impl<'a> NoteBefore<'a> {
    /// The slugs that lead to it, and its uid. `None` where the uid is not valid or one of `others` has it
    /// too. A stated slug that is the file of one of `others`, or that one states as well, may mean that one.
    pub fn told_by_uid<'b>(
        self,
        others: impl Iterator<Item = &'b LoadedDocument>,
    ) -> Option<(Vec<&'a str>, &'a str)> {
        let uid = self.uid.filter(|uid| is_node_uid(uid))?;
        let mut stated = self.stated.map(trim).filter(|stated| *stated != self.file);
        for other in others {
            let fields = other.frontmatter();
            if fields.text("uid") == Some(uid) {
                return None;
            }
            stated = stated.filter(|stated| {
                other.slug() != *stated && fields.text("slug").map(trim) != Some(*stated)
            });
        }
        Some((std::iter::once(self.file).chain(stated).collect(), uid))
    }
}
