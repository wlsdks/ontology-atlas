/// What one ask reads, as `Fetch::subject` tells it. It is compared with another and never read back:
/// a folder as the caller spelled it opens nothing before its grant is asked.
///
/// ```
/// let same = atlas_contract::Subject::of("/shop") == atlas_contract::Subject::of("/shop");
/// ```
/// ```compile_fail,E0277
/// let folder = std::path::Path::new(&atlas_contract::Subject::of("/shop"));
/// ```
#[derive(Clone, PartialEq, Eq, Hash)]
pub struct Subject(Box<str>);

impl Subject {
    pub fn of(asked: &str) -> Self {
        Self(asked.into())
    }
}
