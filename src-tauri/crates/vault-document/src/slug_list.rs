//! The slugs one name may mean, in the order they were added. Nearly every name means one slug,
//! which is held as it is; a list is made only for a name that means several. An index of fifty
//! thousand names then holds no fifty thousand lists, each its own allocation, made and dropped on
//! every call.

#[derive(Debug, Clone)]
pub enum SlugList<T> {
    One(T),
    Several(Vec<T>),
}

impl<T: Copy> SlugList<T> {
    pub fn push(&mut self, slug: T) {
        match self {
            Self::One(first) => *self = Self::Several(vec![*first, slug]),
            Self::Several(slugs) => slugs.push(slug),
        }
    }

    pub fn as_slice(&self) -> &[T] {
        match self {
            Self::One(slug) => std::slice::from_ref(slug),
            Self::Several(slugs) => slugs,
        }
    }

    pub fn as_mut_slice(&mut self) -> &mut [T] {
        match self {
            Self::One(slug) => std::slice::from_mut(slug),
            Self::Several(slugs) => slugs,
        }
    }
}
