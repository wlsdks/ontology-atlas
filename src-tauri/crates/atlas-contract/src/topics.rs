use std::hash::Hash;

/// An id a topic may be keyed by. `Copy` keeps owned text out, since a signal carries no content.
#[diagnostic::on_unimplemented(
    message = "[I7] `{Self}` is not an id: a signal carries ids only",
    label = "name an id type here"
)]
pub trait TopicId: Copy + Eq + Hash + Send + Sync + 'static {}

/// Declares `Topic`, the closed list of what a signal can say has changed. A topic is a name, or a
/// name with ids; a field of any other type does not compile.
#[macro_export]
macro_rules! topics {
    ($($topic:ident $({ $($field:ident: $id:ty),+ $(,)? })?),+ $(,)?) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
        pub enum Topic {
            $($topic $({ $($field: $id),+ })?),+
        }

        const _: () = {
            const fn only_an_id<Id: $crate::TopicId>() {}
            $($($(only_an_id::<$id>();)+)?)+
        };
    };
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    #[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
    pub struct RepositoryId(u32);

    impl crate::TopicId for RepositoryId {}

    crate::topics! {
        Machine,
        Worktrees { repository: RepositoryId },
    }

    #[test]
    fn a_topic_is_told_apart_by_its_name_and_its_ids() {
        let worktrees = |id| Topic::Worktrees {
            repository: RepositoryId(id),
        };
        let changed: HashSet<Topic> =
            [Topic::Machine, worktrees(1), worktrees(2), worktrees(1)].into();
        assert_eq!(changed.len(), 3);
    }
}
