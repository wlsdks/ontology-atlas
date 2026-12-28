use std::sync::Arc;

use crate::branch_tree::shown::KeptTrees;

/// Who answers this crate's operations. Each reads the repository again but for the tree of branches,
/// whose last answers it keeps.
#[derive(Clone, Default)]
pub struct Reads {
    pub(crate) trees: Arc<KeptTrees>,
}
